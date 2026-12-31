// Editor for full mask mode: a stack of images on the unfolded mask.
import { unfold, drawLayer, drawDesign, Warper } from './fullmask.js';
import { fit, locate, toImage, toSheet, outline, forget } from './decal.js';
import { contour, raster, MARGIN, PPM } from './contour.js';
import { BLEED, checker, bounds, paintArt, traceCut, partBounds } from './exporter.js';
import { picture } from './store.js';
const $ = id => document.getElementById(id), MAX = 1500, TRUE_MAX = 240, n = v => (+v).toFixed(2);

export class FullMode {
  constructor({ view, mask, stickers, changed }) { Object.assign(this, { view, mask, stickers, changed, layers: [], sel: null, color: '#ffffff', clear: false, trim: false, margin: MARGIN, seams: true, F: { s: 1, x: 0, y: 0 }, held: null, cv: document.createElement('canvas') }); this.cx = $('flat').getContext('2d'); }
  open() { // first visit: unfold the mask
    if (!this.full) { this.full = unfold(this.mask); this.shape = new Path2D(); for (const l of this.full.loops) { l.forEach((p, i) => i ? this.shape.lineTo(...p) : this.shape.moveTo(...p)); this.shape.closePath(); } this.view.setPatch('full', this.mask, this.full, this.full.box); }
    this.repaint();
  }
  limit(l) { return l?.stick ? Math.round(TRUE_MAX / Math.max(1, l.ratio)) : MAX; } // past this an image cannot stay true
  size(l, w) { l.w = Math.max(5, Math.min(this.limit(l), w)); }
  fitAll(fast) { for (const l of this.layers) if (l.on && l.stick) fit(this.full, this.mask, l, fast); }
  soon() { if (this.q) return; this.q = requestAnimationFrame(() => { this.q = 0; if (this.sel) { this.repaint(true); this.changed(true); } }); } // at most one redraw per frame
  setStick(on) { const l = this.sel; l.stick = on; this.size(l, l.w); this.update(); }
  repaint(fast) { // 3D preview; lighter while dragging
    this.fitAll(fast);
    this.cuts = null; if (this.trim && !fast) { this.cuts = new Path2D(); for (const p of this.pieces()) for (const l of this.onSheet(p)) { l.forEach((q, i) => i ? this.cuts.lineTo(...q) : this.cuts.moveTo(...q)); this.cuts.closePath(); } }
    drawDesign(this.full, this.layers, this.clear || (this.trim && fast) ? null : this.color, fast ? 2.5 : 5, this.cv, false, this.cuts); this.view.setArt('full', this.cv); this.view.items.get('full').on = true; this.view.draw();
  }
  async add(files, note) {
    for (const f of files) {
      let img; try { img = await picture(f); } catch { note(`${f.name} could not be opened. Use a PNG, JPG, WebP or SVG.`); continue; }
      const px = img.naturalWidth || 300, ratio = (img.naturalHeight || px) / px, w = Math.min(100, 100 / ratio), k = this.layers.length % 5;
      this.sel = { id: Math.random(), name: f.name.replace(/\.\w+$/, ''), img, px, ratio, w, x: k * 12, y: -150 + k * 12, rot: 0, flip: false, on: true, stick: true, vector: f.type.includes('svg') }; this.layers.push(this.sel);
    }
    this.update();
  }
  update() { this.repaint(); this.changed(); }
  cover() { const l = this.sel; l.stick = false; const xs = this.full.loops.flat().filter(p => p[0] <= this.full.shellRight + 1), x = xs.map(p => p[0]), y = xs.map(p => p[1]), a = Math.min(...x), b = Math.max(...x), c = Math.min(...y), d = Math.max(...y); l.rot = 0; l.x = (a + b) / 2; l.y = (c + d) / 2; l.w = Math.min(MAX, Math.max(b - a, (d - c) / l.ratio) + 2 * BLEED); this.update(); }
  mirror() { const l = this.sel; this.sel = { ...l, id: Math.random(), name: l.name + ' copy', x: -l.x, rot: -l.rot, geo: null }; // the place is mirrored, not the picture, so text stays readable
    this.layers.push(this.sel); this.update(); }
  move(d) { const i = this.layers.indexOf(this.sel), j = i + d; if (j < 0 || j >= this.layers.length) return; [this.layers[i], this.layers[j]] = [this.layers[j], this.layers[i]]; this.update(); }
  remove() { const l = this.sel; if (!this.layers.some(o => o !== l && o.img === l.img)) forget(l.img); const i = this.layers.indexOf(this.sel); this.layers.splice(i, 1); this.sel = null; this.update(); }

  /* sheet */
  local(l, [x, y]) { if (l.stick) return l.geo ? toImage(this.full, l, x, y) : [1e9, 1e9]; const a = -l.rot * Math.PI / 180, dx = x - l.x, dy = y - l.y; return [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)]; }
  hit(p) { return [...this.layers].reverse().find(l => { if (!l.on) return false; const [x, y] = this.local(l, p); return Math.abs(x) <= l.w / 2 && Math.abs(y) <= l.w * l.ratio / 2; }); }
  handles(l) { // four corners and the rotate handle, in sheet mm
    const w = l.w / 2, h = w * l.ratio, a = l.rot * Math.PI / 180, put = l.stick ? (x, y) => toSheet(l, x, y) : (x, y) => [l.x + x * Math.cos(a) - y * Math.sin(a), l.y + x * Math.sin(a) + y * Math.cos(a)];
    const top = put(0, -h), dx = top[0] - l.x, dy = top[1] - l.y, d = Math.hypot(dx, dy) || 1, k = 26 / this.F.s; return { corners: [[-w, -h], [w, -h], [w, h], [-w, h]].map(p => put(...p)), top, rotate: [top[0] + dx / d * k, top[1] + dy / d * k] };
  }
  grip(p) { // which handle of the selected image is under the pointer
    if (!this.sel?.on || !this.grips) return null; const near = q => Math.hypot(q[0] - p[0], q[1] - p[1]) * this.F.s < 14; return near(this.grips.rotate) ? 'rotate' : this.grips.corners.some(near) ? 'scale' : null;
  }
  bench() {
    const c = $('flat'), x = this.cx, dpr = Math.min(devicePixelRatio || 1, 2), W = c.clientWidth, H = c.clientHeight, b = this.full.box, F = this.F; if (!W || !H) return; c.width = W * dpr; c.height = H * dpr;
    F.s = Math.min(W / (b.w + 16), H / (b.h + 16)); F.x = W / 2 - (b.x + b.w / 2) * F.s; F.y = H / 2 - (b.y + b.h / 2) * F.s; const px = 1 / F.s;
    x.setTransform(dpr * F.s, 0, 0, dpr * F.s, dpr * F.x, dpr * F.y);
    x.globalAlpha = .15; for (const l of this.layers) if (l.on && !l.stick) drawLayer(x, l); x.globalAlpha = 1;
    x.save(); x.clip(this.shape, 'evenodd'); if (this.clear) checker(x, b, 10); x.imageSmoothingQuality = 'high'; x.drawImage(this.cv, b.x, b.y, b.w, b.h); x.restore();
    if (this.cuts) { x.strokeStyle = '#fff'; x.lineWidth = 4 * px; x.stroke(this.cuts); x.strokeStyle = '#c8102e'; x.lineWidth = 1.5 * px; x.stroke(this.cuts); }
    if (this.seams && (!this.trim || this.split)) { // where the printed panels meet
      x.beginPath(); const uv = this.full.uv; for (const s of this.stickers) if (s.on && s.flat) for (const l of s.flat.src) { l.forEach(([a, b, t], k) => { const i = s.flat.verts[a], j = s.flat.verts[b], X = uv[i * 2] + t * (uv[j * 2] - uv[i * 2]), Y = uv[i * 2 + 1] + t * (uv[j * 2 + 1] - uv[i * 2 + 1]); k ? x.lineTo(X, Y) : x.moveTo(X, Y); }); x.closePath(); }
      x.strokeStyle = 'rgba(255,255,255,.7)'; x.lineWidth = 2.5 * px; x.stroke(); x.setLineDash([4 * px, 4 * px]); x.strokeStyle = '#0b4da2'; x.lineWidth = px; x.stroke(); x.setLineDash([]);
    }
    x.strokeStyle = '#10222e'; x.lineWidth = 2 * px; x.stroke(this.shape);
    const l = this.sel; this.grips = null; if (l?.on && (!l.stick || l.geo)) {
      const g = this.grips = this.handles(l), p = new Path2D(); if (l.stick) p.addPath(outline(l)); else { g.corners.forEach((q, i) => i ? p.lineTo(...q) : p.moveTo(...q)); p.closePath(); } p.moveTo(...g.top); p.lineTo(...g.rotate);
      x.strokeStyle = '#fff'; x.lineWidth = 4 * px; x.stroke(p); x.strokeStyle = '#c8102e'; x.lineWidth = 1.75 * px; x.stroke(p);
      x.fillStyle = '#fff'; x.lineWidth = 2 * px; for (const [a, e] of g.corners) { x.beginPath(); x.rect(a - 5 * px, e - 5 * px, 10 * px, 10 * px); x.fill(); x.stroke(); } x.beginPath(); x.arc(...g.rotate, 6 * px, 0, 7); x.fill(); x.stroke();
    }
  }
  at(e) { const r = $('flat').getBoundingClientRect(); return [(e.clientX - r.left - this.F.x) / this.F.s, (e.clientY - r.top - this.F.y) / this.F.s]; }
  down(e) {
    const p = this.at(e), g = this.grip(p), l = g ? this.sel : this.hit(p); if (l !== this.sel) { this.sel = l || null; this.changed(); } if (!l) return;
    this.held = { g: g || 'move', p, w: l.w, rot: l.rot, d: Math.hypot(p[0] - l.x, p[1] - l.y), a: Math.atan2(p[1] - l.y, p[0] - l.x) }; $('flat').setPointerCapture(e.pointerId);
  }
  drag(e) {
    const p = this.at(e), h = this.held, l = this.sel; if (!h) { const g = this.grip(p); $('flat').style.cursor = g === 'rotate' ? 'grab' : g ? 'nwse-resize' : this.hit(p) ? 'move' : 'default'; return; }
    if (h.g === 'move') { l.x += p[0] - h.p[0]; l.y += p[1] - h.p[1]; h.p = p; }
    else if (h.g === 'scale') this.size(l, h.w * Math.hypot(p[0] - l.x, p[1] - l.y) / (h.d || 1));
    else { let r = h.rot + (Math.atan2(p[1] - l.y, p[0] - l.x) - h.a) * 180 / Math.PI; r = ((r + 180) % 360 + 360) % 360 - 180; if (e.shiftKey) r = Math.round(r / 15) * 15; l.rot = Math.round(r); }
    this.soon();
  }
  up() { if (this.held) { this.held = null; this.update(); } }
  wheel(e) { const l = this.sel; if (!l) return; const p = this.at(e), w = l.w; this.size(l, w * Math.exp(-e.deltaY * .0015)); if (!l.stick) { const k = l.w / w; l.x = p[0] + (l.x - p[0]) * k; l.y = p[1] + (l.y - p[1]) * k; } this.soon(); clearTimeout(this.t); this.t = setTimeout(() => this.update(), 200); }
  /* dragging on the 3D mask */
  grab(hit) { const l = this.sel; if (!l?.stick || !l.on) return false; const p = this.spot(hit); if (this.hit(p) !== l) return false; this.from = [p[0] - l.x, p[1] - l.y]; return true; }
  pull(hit) { const p = this.spot(hit), l = this.sel; l.x = p[0] - this.from[0]; l.y = p[1] - this.from[1]; this.soon(); }
  key(e) { const l = this.sel, s = e.shiftKey ? 10 : 1, m = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]; if (!l) return; if (m) { l.x += m[0]; l.y += m[1]; } else if (e.key === 'Delete' || e.key === 'Backspace') return e.preventDefault(), this.remove(); else return; e.preventDefault(); this.update(); }
  spot(hit) { return [0, 1].map(a => hit.bary.reduce((t, w, k) => t + w * this.full.uv[this.mask.idx[hit.face * 3 + k] * 2 + a], 0)); } // clicked point on the mask -> sheet

  /* cutting around the artwork */
  pieces() { // one sticker per image, or per group of overlapping images; what follows the flat sheet is cut out of the panels
    const L = this.layers.filter(l => l.on), m = this.margin, ready = this.stickers.filter(s => s.on && s.flat), key = JSON.stringify([m, L.map(l => [l.id, l.x, l.y, l.w, l.rot, l.flip, l.stick]), ready.map(s => [s.id, s.area, s.outline])]); if (this.pk === key) return this.ps;
    this.fitAll(); const old = this.seen || new Map(), seen = this.seen = new Map(), once = (k, make) => { const v = old.has(k) ? old.get(k) : make(); seen.set(k, v); return v; }, id = l => [l.id, l.x, l.y, l.w, l.rot, l.stick].join(); // slow parts are kept while an image stays put
    const pts = new Map(L.map(l => { const q = this.sheetPoint(l), w = l.w / 2, h = w * l.ratio; return [l, once(id(l), () => Array.from({ length: 81 }, (_, i) => q((i % 9 / 4 - 1) * w, ((i / 9 | 0) / 4 - 1) * h)))]; }));
    const touch = (a, b) => pts.get(b).some(p => { const [x, y] = this.local(a, p); return Math.abs(x) < a.w / 2 + m && Math.abs(y) < a.w * a.ratio / 2 + m; }), groups = [];
    for (const l of L) { const hit = groups.filter(g => g.some(o => touch(o, l) || touch(l, o))); for (const g of hit) groups.splice(groups.indexOf(g), 1); groups.push([...hit.flat(), l]); }
    const out = [], rest = [];
    for (const g of groups) {
      const one = g.length === 1 && g[0], host = g.every(l => l.stick) && (one || once(g.map(id).join('|'), () => this.host(g, pts))); if (!host) { rest.push(...g); continue; }
      const o = host.geo.off, a = host.rot * Math.PI / 180, w = one.w / 2, h = w * one.ratio;
      const box = bounds(one ? [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a) + o[0], x * Math.sin(a) + y * Math.cos(a) + o[1]]) : host.points.map(p => [p[0] + o[0], p[1] + o[1]]), m + 3), flat = host.geo;
      const st = { name: one ? one.name : `${g.at(-1).name} + ${g.length - 1} more`, flat, layers: this.layers.filter(l => g.includes(l)) }; if (one) st.art = { ...one, x: o[0], y: o[1] };
      this.shapeOf(st, box, null); if (st.cut.length) out.push(st);
    }
    this.split = rest.length > 0; const R = this.layers.filter(l => rest.includes(l));
    if (R.length) { const d = drawDesign(this.full, R, null, PPM); for (const s of ready) { const st = { name: s.name, flat: s.flat, outline: s.outline, layers: R }; this.shapeOf(st, partBounds(st, 2), d, st); if (st.cut.length) out.push(st); } }
    this.pk = key; return this.ps = out;
  }
  sheetPoint(l) { const a = l.rot * Math.PI / 180; return l.stick ? (x, y) => toSheet(l, x, y) : (x, y) => [l.x + x * Math.cos(a) - y * Math.sin(a), l.y + x * Math.sin(a) + y * Math.cos(a)]; }
  host(g, pts) { // one flat piece of mask that holds the whole group, if it is small enough to lie flat
    const all = g.flatMap(l => pts.get(l)).filter(p => locate(this.full, ...p)); if (!all.length) return null; const b = bounds(all); let r = Math.hypot(b.w, b.h) / 2;
    for (let z = 0; z < 4 && r < 170; z++, r *= 1.3) { const p = { x: b.x + b.w / 2, y: b.y + b.h / 2, w: r * Math.SQRT2, ratio: 1, rot: 0, geo: null }; const reach = () => (p.points = all.map(q => toImage(this.full, p, ...q))).every(q => Math.hypot(...q) <= r + 1);
      fit(this.full, this.mask, p, true); if (!reach()) continue; p.geo = null; fit(this.full, this.mask, p); if (p.geo.stretch > .15) return null; if (reach()) return p; } // rough check first, the exact fit is slow
    return null;
  }
  shapeOf(st, box, design, part) { // trace the cut line of one piece
    const wp = this.wp ??= new Warper(this.full); let art, there;
    if (st.art) art = raster(box, x => paintArt(x, { art: st.art, clear: true }, box)); else wp.load(design || drawDesign(this.full, st.layers, null, PPM), true);
    const w = art?.w || Math.ceil(box.w * PPM), h = art?.h || Math.ceil(box.h * PPM), draw = wp.mesh(st.flat, box, w, h), read = cv => raster({ x: 0, y: 0, w: w / PPM, h: h / PPM }, x => { x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(cv, 0, 0); }).a;
    art ||= { a: read(draw(0)) }; there = part ? raster(box, x => { traceCut(x, part); x.fill('evenodd'); }).a : read(draw(1));
    st.cut = contour(art.a, there.map(v => v > 127), w, h, box, this.margin); if (st.cut.length) { const b = bounds(st.cut.flat()); st.w = b.w; st.h = b.h; }
  }
  onSheet(p) { // cut line of a piece -> sheet
    const f = p.flat, to = f.sheet || ((i => { f.verts.forEach((v, k) => { i[k * 2] = this.full.uv[v * 2]; i[k * 2 + 1] = this.full.uv[v * 2 + 1]; }); return i; })(new Float32Array(f.verts.length * 2)));
    const find = (x, y) => { for (const r of [0, .3, .8]) for (let a = 0; a < (r ? 8 : 1); a++) { const h = locate(f, x + Math.cos(a * Math.PI / 4) * r, y + Math.sin(a * Math.PI / 4) * r); if (h) return [0, 1].map(k => h.bary.reduce((s, q, j) => s + q * to[f.tri[h.face * 3 + j] * 2 + k], 0)); } return null; };
    return p.cut.map(l => l.flatMap((q, i) => { const n = l[(i + 1) % l.length], k = Math.max(1, Math.ceil(Math.hypot(n[0] - q[0], n[1] - q[1]) / 4)); return Array.from({ length: k }, (_, j) => find(q[0] + (n[0] - q[0]) * j / k, q[1] + (n[1] - q[1]) * j / k)).filter(Boolean); })).filter(l => l.length > 2);
  }

  /* output */
  async print(make) { // hand each panel a way to pull its artwork out of the design
    this.fitAll();
    const b = this.full.box, ppm = Math.min(12, 8000 / b.w), w = new Warper(this.full), load = layers => { if (w.has !== layers) w.load(drawDesign(this.full, layers, this.clear ? null : this.color, ppm, undefined, true), this.clear); w.has = layers; };
    try {
      if (this.trim) return await make(this.pieces().map(p => ({ ...p, color: this.color, clear: this.clear, warp: p.art ? null : (box, W, H) => { load(p.layers); return w.panel(p.flat, box, W, H); } })));
      load(this.layers);
      return await make(this.stickers.filter(s => s.on && s.flat).map(s => ({ ...s, cut: null, w: partBounds(s).w, h: partBounds(s).h, warp: (box, W, H) => w.panel(s.flat, box, W, H) }))); } finally { w.free(); }
  }
  svg() {
    this.fitAll();
    const b = this.full.box, cv = drawDesign(this.full, this.layers, this.clear ? null : this.color, Math.min(8, 6000 / b.w), undefined, true), d = this.full.loops.map(l => `M${l.map(p => p.map(n).join(' ')).join('L')}Z`).join('');
    return new Blob([`<svg xmlns="http://www.w3.org/2000/svg" width="${n(b.w)}mm" height="${n(b.h)}mm" viewBox="${n(b.x)} ${n(b.y)} ${n(b.w)} ${n(b.h)}"><title>Full mask design sheet. For design, not for cutting vinyl.</title><clipPath id="mask"><path clip-rule="evenodd" d="${d}"/></clipPath><image clip-path="url(#mask)" x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" preserveAspectRatio="none" href="${cv.toDataURL('image/png')}"/><path id="outline" d="${d}" fill="none" stroke="#10222e" stroke-width=".6"/></svg>`], { type: 'image/svg+xml' });
  }
}
