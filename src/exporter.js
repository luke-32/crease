// Real-size output. 1 unit = 1 mm in the SVG; the PDF converts mm to points (72 / 25.4).
export const BLEED = 3;
const DPI = 300, K = 72 / 25.4, n = v => (+v).toFixed(3);

export function curve(pts) { // closed smooth curve through the points -> bezier segments
  const L = pts.length, at = i => pts[(i + L) % L];
  return pts.map((p, i) => { const a = at(i - 1), b = at(i + 1), c = at(i + 2); return [p, [p[0] + (b[0] - a[0]) / 6, p[1] + (b[1] - a[1]) / 6], [b[0] - (c[0] - p[0]) / 6, b[1] - (c[1] - p[1]) / 6], b]; });
}
export const sample = (pts, k = 10) => curve(pts).flatMap(([a, b, c, d]) => Array.from({ length: k }, (_, i) => { const t = i / k, s = 1 - t; return [0, 1].map(q => s * s * s * a[q] + 3 * s * s * t * b[q] + 3 * s * t * t * c[q] + t * t * t * d[q]); }));
export const bounds = (poly, m = 0) => { const X = poly.map(p => p[0]), Y = poly.map(p => p[1]), x = Math.min(...X) - m, y = Math.min(...Y) - m; return { x, y, w: Math.max(...X) + m - x, h: Math.max(...Y) + m - y }; };
export function trace(ctx, pts) { ctx.beginPath(); curve(pts).forEach(([a, b, c, d], i) => { if (!i) ctx.moveTo(...a); ctx.bezierCurveTo(...b, ...c, ...d); }); ctx.closePath(); }

// the line that gets cut: the drawn outline, or the outline trimmed to the mask edge
// st.cut, when there is one, goes around the artwork instead of around the whole part
const lines = st => st.cut?.length ? st.cut : st.flat?.edge && st.flat.loops.length ? st.flat.loops : null;
export function traceCut(ctx, st) {
  const L = lines(st); if (!L) return trace(ctx, st.outline);
  ctx.beginPath(); for (const l of L) { l.forEach((p, i) => i ? ctx.lineTo(...p) : ctx.moveTo(...p)); ctx.closePath(); }
}
export const cutBounds = (st, m = 0) => bounds(lines(st)?.flat() || sample(st.outline), m);
export const partBounds = (st, m = 0) => cutBounds({ flat: st.flat, outline: st.outline }, m); // the whole part, whatever gets cut

export function checker(ctx, box, step = 5) { // on screen only: shows where a sticker is transparent
  ctx.fillStyle = '#fff'; ctx.fillRect(box.x, box.y, box.w, box.h); ctx.fillStyle = '#d5dde2'; ctx.beginPath();
  for (let x = Math.floor(box.x / step); x * step < box.x + box.w; x++) for (let y = Math.floor(box.y / step); y * step < box.y + box.h; y++) if ((x + y) & 1) ctx.rect(x * step, y * step, step, step);
  ctx.fill();
}
export function paintArt(ctx, st, box) { // everything in mm
  const a = st.art;
  if (!st.clear) { ctx.fillStyle = st.color; ctx.fillRect(box.x, box.y, box.w, box.h); }
  if (a) { ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(a.rot * Math.PI / 180); if (a.flip) ctx.scale(-1, 1); const h = a.w * a.ratio; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(a.img, -a.w / 2, -h / 2, a.w, h); ctx.restore(); return; }
  if (st.clear) return;
  // no artwork yet: a 10 mm grid, so distortion is easy to see and to measure on a paper print
  ctx.fillStyle = 'rgba(255,255,255,.2)';
  for (let x = Math.floor(box.x / 10); x * 10 < box.x + box.w; x++) for (let y = Math.floor(box.y / 10); y * 10 < box.y + box.h; y++) if ((x + y) & 1) ctx.fillRect(x * 10, y * 10, 10, 10);
  ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = .7; ctx.beginPath(); ctx.moveTo(-400, 0); ctx.lineTo(400, 0); ctx.moveTo(0, -400); ctx.lineTo(0, 400); ctx.stroke();
}
export function render(st, ppm, bleed, pad = 0) { // bleed 0 = preview: the 3D mesh already ends at the mask edge
  const box = bleed ? cutBounds(st, bleed + pad) : partBounds(st, pad), cv = document.createElement('canvas'); ppm = Math.min(ppm, 6000 / Math.max(box.w, box.h));
  cv.width = Math.ceil(box.w * ppm); cv.height = Math.ceil(box.h * ppm); const x = cv.getContext('2d');
  x.scale(cv.width / box.w, cv.height / box.h); x.translate(-box.x, -box.y); bleed || st.cut?.length ? traceCut(x, st) : trace(x, st.outline); x.fillStyle = '#000'; x.fill('evenodd');
  if (bleed) { x.lineJoin = 'round'; x.lineWidth = bleed * 2; x.stroke(); }
  x.globalCompositeOperation = 'source-in'; // needs one single paint call
  const art = document.createElement('canvas'); art.width = cv.width; art.height = cv.height; const y = art.getContext('2d');
  if (st.warp) y.drawImage(st.warp(box, art.width, art.height), 0, 0); else { y.scale(cv.width / box.w, cv.height / box.h); y.translate(-box.x, -box.y); paintArt(y, st, box); }
  x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(art, 0, 0); return { cv, box };
}
const jpeg = async cv => { const w = document.createElement('canvas'); w.width = cv.width; w.height = cv.height; const x = w.getContext('2d'); x.drawImage(cv, 0, 0); x.globalCompositeOperation = 'destination-over';
  for (const r of [1, 3, 8]) for (let a = 0; a < 8; a++) x.drawImage(cv, Math.cos(a * Math.PI / 4) * r, Math.sin(a * Math.PI / 4) * r); // colour runs past the soft edges, so the mask below leaves no white fringe
  x.fillStyle = '#fff'; x.fillRect(0, 0, w.width, w.height); return new Uint8Array(await (await new Promise(r => w.toBlob(r, 'image/jpeg', .94))).arrayBuffer()); };
async function alpha(cv) { // the see-through part of the picture, as a PDF soft mask
  const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, a = new Uint8Array(d.length / 4); for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
  return new Uint8Array(await new Response(new Blob([a]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
}
const ascii = s => s.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/[\\()]/g, '\\$&');

export async function makePDF(stickers, maskName) {
  const objs = [null, null, null], add = (head, data) => objs.push({ head, data }); // 1 catalog, 2 pages, 3 font
  const pages = [], enc = new TextEncoder();
  for (const [si, st] of stickers.entries()) {
    const { cv, box } = render(st, DPI / 25.4, BLEED, 1), soft = add(`/Type/XObject/Subtype/Image/Width ${cv.width}/Height ${cv.height}/ColorSpace/DeviceGray/BitsPerComponent 8/Filter/FlateDecode`, await alpha(cv)), img = add(`/Type/XObject/Subtype/Image/Width ${cv.width}/Height ${cv.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/SMask ${soft} 0 R`, await jpeg(cv));
    const M = 10, FOOT = 26; let W = 210, H = 297, land = false; const fits = (w, h) => box.w <= w - 2 * M && box.h <= h - 2 * M - FOOT;
    if (!fits(W, H) && fits(H, W)) { [W, H] = [H, W]; land = true; }
    const aw = W - 2 * M, ah = H - 2 * M - FOOT, ov = 10, cols = box.w <= aw ? 1 : Math.ceil((box.w - ov) / (aw - ov)), rows = box.h <= ah ? 1 : Math.ceil((box.h - ov) / (ah - ov));
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const ox = cols > 1 ? M - c * (aw - ov) : (W - box.w) / 2, oy = rows > 1 ? M - r * (ah - ov) : M + (ah - box.h) / 2; // page position of the box corner, y down
      const X = x => n((x - box.x + ox) * K), Y = y => n((H - (y - box.y + oy)) * K), mm = v => n(v * K);
      let s = `q ${mm(M)} ${mm(H - M - ah)} ${mm(aw)} ${mm(ah)} re W n\nq ${mm(box.w)} 0 0 ${mm(box.h)} ${X(box.x)} ${Y(box.y + box.h)} cm /Im Do Q\n`;
      let cut = ''; const L = lines(st); if (L) for (const l of L) cut += l.map((p, i) => `${X(p[0])} ${Y(p[1])} ${i ? 'l' : 'm'}\n`).join('') + 'h\n'; else curve(st.outline).forEach(([a, b, d, e], i) => { if (!i) cut += `${X(a[0])} ${Y(a[1])} m\n`; cut += `${X(b[0])} ${Y(b[1])} ${X(d[0])} ${Y(d[1])} ${X(e[0])} ${Y(e[1])} c\n`; }); s += `1 1 1 RG ${mm(.9)} w\n${cut}h S\n0.78 0.06 0.18 RG ${mm(.25)} w\n${cut}h S\n`; // white halo keeps the line visible on any artwork
      s += 'Q\n';
      const T = (x, y, size, t) => `BT /F ${size} Tf 0.06 0.13 0.18 rg ${mm(x)} ${mm(y)} Td (${ascii(t)}) Tj ET\n`, b = 13;
      s += `0.06 0.13 0.18 RG ${mm(.25)} w ${mm(M)} ${mm(b)} m ${mm(M + 100)} ${mm(b)} l S\n`; for (let i = 0; i <= 10; i++) s += `${mm(M + i * 10)} ${mm(b)} m ${mm(M + i * 10)} ${mm(b + (i % 5 ? 2 : 4))} l S\n`;
      s += T(M, b - 4.5, 7.5, 'This line must measure 100 mm. Print at 100% / Actual size, never "Fit to page".');
      s += T(M, b + 14, 12, `${si + 1}. ${st.name}`) + T(M, b + 8.5, 7.5, `${maskName}   ${st.w.toFixed(0)} x ${st.h.toFixed(0)} mm   up is up   red = cut${rows * cols > 1 ? `   sheet ${r * cols + c + 1} of ${rows * cols}, overlap 10 mm` : ''}`);
      const content = add('', enc.encode(s)); pages.push(add(`/Type/Page/Parent 2 0 R/MediaBox[0 0 ${mm(W)} ${mm(H)}]/Resources<</XObject<</Im ${img} 0 R>>/Font<</F 3 0 R>>>>/Contents ${content} 0 R`));
    }
  }
  objs[0] = { head: '/Type/Catalog/Pages 2 0 R' }; objs[1] = { head: `/Type/Pages/Count ${pages.length}/Kids[${pages.map(p => p + ' 0 R').join(' ')}]` }; objs[2] = { head: '/Type/Font/Subtype/Type1/BaseFont/Helvetica' };
  const parts = [], off = []; let len = 0; const put = d => { d = typeof d === 'string' ? enc.encode(d) : d; parts.push(d); len += d.length; };
  put('%PDF-1.4\n'); objs.forEach((o, i) => { off.push(len); put(`${i + 1} 0 obj\n<<${o.head}${o.data ? `/Length ${o.data.length}` : ''}>>\n`); if (o.data) { put('stream\n'); put(o.data); put('\nendstream\n'); } put('endobj\n'); });
  const xr = len; put(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${xr}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

export function makeSVG(stickers) {
  let x = 5, H = 0, body = ''; const esc = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  for (const [i, st] of stickers.entries()) {
    const { cv, box } = render(st, DPI / 25.4, BLEED, 1), d = lines(st) ? lines(st).map(l => `M${l.map(p => p.map(n).join(' ')).join('L')}Z`).join('') : curve(st.outline).map(([a, b, c, e], k) => `${k ? '' : `M${a.map(n)}`}C${b.map(n)} ${c.map(n)} ${e.map(n)}`).join('') + 'Z';
    body += `<g id="sticker-${i + 1}" transform="translate(${n(x - box.x)} ${n(5 - box.y)})"><title>${esc(st.name)}</title><image id="art-${i + 1}" x="${n(box.x)}" y="${n(box.y)}" width="${n(box.w)}" height="${n(box.h)}" preserveAspectRatio="none" href="${cv.toDataURL('image/png')}"/><path id="cut-${i + 1}" d="${d}" fill="none" stroke="#c8102e" stroke-width=".25"/>`;
    body += '</g>\n'; x += box.w + 5; H = Math.max(H, box.h + 10);
  }
  return new Blob([`<svg xmlns="http://www.w3.org/2000/svg" width="${n(x)}mm" height="${n(H)}mm" viewBox="0 0 ${n(x)} ${n(H)}">\n${body}</svg>`], { type: 'image/svg+xml' });
}
