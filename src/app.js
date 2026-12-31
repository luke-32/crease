import { buildMask } from './masks.js';
import { flatten, raycast, inside } from './flatten.js';
import { View } from './view3d.js';
import { FullMode } from './fullui.js';
import { silhouette } from './fullmask.js';
import { sample, bounds, trace, traceCut, cutBounds, partBounds, paintArt, checker, render, makePDF, makeSVG, BLEED } from './exporter.js';
import { contour, raster, MARGIN } from './contour.js';
import { picture, tag, read, write, wipe } from './store.js';
const $ = id => document.getElementById(id);
const say = t => $('say').textContent = t;
const mirrorPts = pts => pts.map(([x, y]) => [-x, y]).reverse(), oval = (a, b) => Array.from({ length: 8 }, (_, i) => [a * Math.cos(i * Math.PI / 4), b * Math.sin(i * Math.PI / 4)]);
// Panels run past the mask on purpose: the cut line is trimmed to the real edge (see cutLoops).
// Flat mm around the anchor, x right, y down, seen from outside; the left side has the face on its left.
const D = Math.SQRT1_2;
const SIDE = [[-74, -69], [5, -67], [80, -67], [86, 5], [82, 80], [10, 112], [-40, 145], [-84, 140], [-84, 60], [-76, -20]];
const TEMPLE = [[-108, -2], [-68, -36], [0, -44], [82, -44], [88, 0], [82, 40], [0, 41], [-48, 44], [-62, 80], [-116, 84]];
const PRESETS = [
  ['Forehead', '#0b4da2', [0, 70, 400], [0, 0, -1], [[-56, -50], [0, -50], [56, -50], [52, 0], [52, 60], [0, 62], [-52, 60], [-52, 0]]],
  ['Crown', '#0b4da2', [0, 425, 340], [0, -D, -D], [[-50, 34], [0, 30], [50, 34], [48, -20], [49, -95], [50, -165], [0, -167], [-50, -165], [-49, -95], [-48, -20]]],
  ['Left temple', '#c8102e', [310, 280, -10], [-.8, -.6, 0], TEMPLE],
  ['Right temple', '#c8102e', [-310, 280, -10], [.8, -.6, 0], mirrorPts(TEMPLE)],
  ['Left side', '#10222e', [400, -2, -31], [-1, 0, 0], SIDE],
  ['Right side', '#10222e', [-400, -2, -31], [1, 0, 0], mirrorPts(SIDE)],
  ['Chin', '#0b4da2', [0, -100, 400], [0, 0, -1], [[-78, -75], [0, -48], [78, -75], [82, 0], [50, 75], [0, 82], [-50, 75], [-82, 0]]],
  ['Back plate', '#0b4da2', [0, 45, -400], [0, 0, 1], [[-55, -110], [0, -112], [55, -110], [55, 0], [55, 110], [0, 112], [-55, 110], [-55, 0]]],
];
let mode = 'panels', full = null, stash = null; // stash: saved full mask design, until that mode is opened
let nid = 1, mask, view, sel, placing = null;
const make = (name, color, o, d, outline) => ({ id: nid++, name, color, ray: { o, d }, outline: outline.map(p => [...p]), base: outline.map(p => [...p]), on: true, art: null });
const stickers = PRESETS.map(p => make(...p));

function reflow(s) { // geometry changed: flatten again
  const hit = raycast(mask, s.ray.o, s.ray.d); s.lost = !hit; if (!hit) { s.flat = null; view.drop(s.id); return; }
  const poly = sample(s.outline); s.flat = flatten(mask, hit, poly); s.hit = hit; s.local = null;
  s.box = partBounds(s, 1); view.setPatch(s.id, mask, s.flat, s.box); repaint(s);
}
function cutAround(s) { // s.cut: the line around the artwork, or null to cut the whole part
  s.cut = null; if (s.trim && s.art) { const box = partBounds(s, 2), { a, w, h } = raster(box, x => paintArt(x, { ...s, clear: true }, box)); s.cut = contour(a, raster(box, x => { traceCut(x, s); x.fill('evenodd'); }).a.map(v => v > 127), w, h, box, s.margin ?? MARGIN); }
  const b = cutBounds(s); s.w = b.w; s.h = b.h;
}
const prints = s => s.on && s.flat && !(s.trim && !s.cut?.length); // cutting around artwork needs artwork
function repaint(s) { if (!s.flat) return; cutAround(s); view.setArt(s.id, render(s, 5, 0, 1).cv); view.items.get(s.id).on = s.on && mode === 'panels'; view.draw(); touch(); }
async function loadMask() { // panels are fitted one at a time so the page stays usable
  mask = buildMask(); view.setMask(mask);
  ui(); view.draw();
  for (const s of [...stickers]) { await new Promise(r => setTimeout(r)); if (!s.flat && stickers.includes(s)) { reflow(s); ui(); } }
  if (mode === 'full') { full.repaint(); ui(); } // artwork that falls back to panels had to wait for them
}
const verdict = s => s.stretch < .03 ? ['Lies flat', '#2c8a57'] : s.stretch < .08 ? ['Heat and stretch', '#d99a00'] : ['Too curved for one piece', '#c8102e'];

// Right panel, one step at a time: type -> parts -> detail (separate panels) or type -> sheet -> image (full mask).
let screen = 'type';
const TEXT = { type: ['', 'What are you making?'], parts: ['Separate panels', 'Pick a part'], detail: ['Separate panels', ''], sheet: ['Full mask', 'Images'], image: ['Full mask', ''] };
const HELPS = { type: 'Drag to turn, scroll to zoom.', parts: 'Click a part on the mask to open it.', detail: 'Drag to turn, scroll to zoom.', sheet: 'Click an image on the mask to open it.', image: 'Drag the image to move it. Drag anywhere else to turn the mask.' };
const help = () => say(HELPS[screen]), icon = n => `<svg class="i" aria-hidden="true"><use href="#${n}"/></svg>`;
function go(s) {
  const moved = s !== screen; screen = s; document.body.dataset.screen = s;
  for (const e of document.querySelectorAll('[data-on]')) e.hidden = !e.dataset.on.split(' ').includes(s);
  $('over').textContent = TEXT[s][0]; $('title').textContent = s === 'image' ? full.sel.name : TEXT[s][1];
  if (moved) { held = null; if (!placing) help(); }
}
function back() { if (placing) endPlace(); if (screen === 'image') { full.sel = null; return ui(); } go(screen === 'detail' ? 'parts' : 'type'); ui(); }
function open(s, turn) { sel = s; go('detail'); ui(); if (turn) face(s); }
function face(s) { // turn the mask so the part faces you
  const d = s.ray.d, l = Math.hypot(...d), y0 = view.yaw, p0 = view.pitch, dy = Math.atan2(Math.sin(Math.atan2(-d[0], -d[2]) - y0), Math.cos(Math.atan2(-d[0], -d[2]) - y0)), dp = Math.max(-.6, Math.min(1.4, Math.asin(-d[1] / l))) + .08 - p0, t0 = performance.now(), T = matchMedia('(prefers-reduced-motion:reduce)').matches ? 1 : 450, id = face.id = {};
  const step = () => { if (face.id !== id) return; const t = Math.min(1, (performance.now() - t0) / T), e = 1 - (1 - t) ** 3; view.yaw = y0 + dy * e; view.pitch = p0 + dp * e; view.draw(); if (t < 1) requestAnimationFrame(step); }; step();
}
async function setMode(m) {
  if (!mask) return;
  if (placing) endPlace();
  if (m === 'full') {
    if (!full) { say('Unfolding the mask…'); await new Promise(r => setTimeout(r, 30)); if (!full) { full = new FullMode({ view, mask, stickers, changed: light => light ? fullPanel() : ui() }); if (stash) Object.assign(full, stash, { margin: stash.margin ?? MARGIN }); $('fseams').checked = full.seams; } }
    mode = m; full.open(); view.heat = false; $('heat').firstElementChild.checked = false;
  } else { mode = m; if (full) view.items.get('full').on = false; }
  for (const s of stickers) if (s.flat) view.items.get(s.id).on = s.on && m === 'panels';
  go(m === 'full' ? 'sheet' : 'parts'); help(); ui(); view.draw();
}
function row({ pic, name, note, on, label, open, toggle }) {
  const li = document.createElement('li'), b = document.createElement('button'), t = document.createElement('span'), c = document.createElement('input'); b.className = 'pick'; t.className = 'txt'; t.textContent = name;
  if (note) { const s = document.createElement('small'); s.textContent = note[0]; s.style.setProperty('--c', note[1]); t.append(s); }
  b.append(pic, t); b.insertAdjacentHTML('beforeend', icon('next')); b.onclick = open; c.type = 'checkbox'; c.checked = on; c.setAttribute('aria-label', label); c.onchange = () => toggle(c.checked); li.append(c, b); return li;
}
function thumb(s) { // the real cut shape with its artwork
  const c = document.createElement('canvas'); c.width = c.height = 112; c.className = 'pic'; if (!s.flat) return c; const x = c.getContext('2d'), b = cutBounds(s), k = 104 / Math.max(b.w, b.h);
  x.translate(56, 56); x.scale(k, k); x.translate(-b.x - b.w / 2, -b.y - b.h / 2); traceCut(x, s); x.clip('evenodd'); if (s.clear) checker(x, b, 12); if (s.art) paintArt(x, s, b); else if (!s.clear) { x.fillStyle = s.color; x.fillRect(b.x, b.y, b.w, b.h); } return c;
}
const slide = (id, v) => { const e = $(id); e.value = v; e.style.setProperty('--p', (e.value - e.min) / (e.max - e.min)); };
document.addEventListener('input', e => { if (e.target.type === 'range') slide(e.target.id, e.target.value); }, true);

function ui() {
  touch();
  if (mode === 'full') return fullList();
  const out = stickers.some(prints); $('pdf').disabled = $('svg').disabled = !out;
  if (screen === 'parts') $('parts').replaceChildren(...stickers.map(s => row({ pic: thumb(s), name: s.name, note: s.lost ? ['Not on this mask', '#ba1a1a'] : s.flat ? s.trim && !s.cut?.length ? ['No artwork to cut around, will not print', '#72787e'] : verdict(s.flat) : ['Fitting…', '#72787e'], on: s.on, label: `Show and print ${s.name}`, open: () => open(s, true), toggle: v => { s.on = v; repaint(s); ui(); } })));
  $('trimall').checked = stickers.length > 0 && stickers.every(s => s.trim);
  $('seeall').checked = stickers.length > 0 && stickers.every(s => s.clear);
  panel();
}
function fullList() {
  if (screen === 'sheet' || screen === 'image') go(full.sel ? 'image' : 'sheet');
  $('layers').replaceChildren(...[...full.layers].reverse().map(l => { const i = new Image(); i.src = l.img.src; i.alt = ''; i.className = 'pic'; return row({ pic: i, name: l.name, on: l.on, label: `Show ${l.name}`, open: () => { full.sel = l; ui(); }, toggle: v => { l.on = v; full.update(); } }); }));
  const waiting = stickers.some(s => s.on && !s.flat && !s.lost); $('svg').disabled = false; $('pdf').disabled = waiting || (full.trim ? !full.layers.some(l => l.on) : !stickers.some(s => s.on && s.flat)); if (full.trim) $('svg').disabled = $('pdf').disabled; fullPanel();
}
function fullPanel(note) {
  touch();
  const l = full.sel, i = full.layers.indexOf(l); for (const id of ['fcover', 'fflip', 'fmirror', 'fdel', 'fmove', 'fsize', 'frot', 'fstick']) $(id).disabled = !l; $('fup').disabled = !l || i === full.layers.length - 1; $('fdown').disabled = !l || i === 0;
  $('fstick').checked = !!l?.stick; $('fsize').max = full.limit(l); const d = l?.stick && l.geo && !l.geo.quick ? l.geo.stretch * 100 : null;
  $('fnote').textContent = !l?.stick ? 'Follows the flat sheet, so it bends on the mask.' : d === null ? 'Keeps its shape on the mask.' : d < 8 ? `Keeps its shape on the mask, within ${Math.max(1, Math.ceil(d))}%.` : `Too big or too curved here to stay true: up to ${Math.ceil(d)}% off. Smaller images stay truer.`;
  slide('fsize', l ? l.w : 160); slide('frot', l ? l.rot : 0); $('fsizeo').textContent = l ? `${l.w.toFixed(0)} mm` : ''; $('froto').textContent = l ? `${l.rot}°` : ''; $('fcolor').value = full.color; $('fsee').checked = $('fcolor').disabled = !!full.clear;
  const dpi = l && !l.vector ? l.px / l.w * 25.4 : 999; $('fwarn').textContent = dpi < 150 ? `Image prints at about ${dpi.toFixed(0)} dpi. Use a bigger file or make it smaller.` : '';
  $('ftrim').checked = !!full.trim; $('fmarginrow').hidden = !full.trim; slide('fmargin', full.margin); $('fmargino').textContent = `${full.margin} mm`;
  $('empty').textContent = note || (full.layers.length ? '' : 'No images yet. Add some, or drop them on the sheet.'); bench();
}
function panel() {
  touch();
  for (const id of ['name', 'fill', 'flip', 'clear', 'size', 'rot', 'move', 'mirror', 'reset', 'del', 'color', 'see', 'trim', 'file', 'area']) $(id).disabled = !sel;
  $('dims').textContent = $('fit').textContent = $('warn').textContent = ''; if (!sel) { $('name').value = ''; return bench(); }
  const a = sel.art; if (document.activeElement !== $('name')) $('name').value = sel.name; $('color').value = sel.color; $('trim').checked = !!sel.trim; $('marginrow').hidden = !sel.trim; slide('margin', sel.margin ?? MARGIN); $('margino').textContent = `${sel.margin ?? MARGIN} mm`; $('see').checked = $('color').disabled = !!sel.clear; slide('area', sel.area || 100); $('areao').textContent = `${sel.area || 100}%`;
  for (const id of ['fill', 'flip', 'clear', 'size', 'rot']) $(id).disabled = !a;
  slide('size', a ? a.w : 100); slide('rot', a ? a.rot : 0); $('sizeo').textContent = a ? `${a.w.toFixed(0)} mm` : ''; $('roto').textContent = a ? `${a.rot}°` : '';
  if (sel.flat) {
    const [t, c] = verdict(sel.flat), dpi = a && !a.vector ? a.px / a.w * 25.4 : 999; $('dims').textContent = `${sel.w.toFixed(0)} × ${sel.h.toFixed(0)} mm`; $('fit').textContent = `${t}, ${(sel.flat.stretch * 100).toFixed(1)}% stretch`; $('fit').style.setProperty('--c', c);
    if (dpi < 150) $('warn').textContent = `Image prints at only ${dpi.toFixed(0)} dpi. Use a bigger file or make it smaller.`;
  } else if (sel.lost) $('warn').textContent = 'This spot does not exist on this mask. Use Move on mask.';
  bench();
}

/* flat bench */
const fc = $('flat'), fx = fc.getContext('2d'); let F = { s: 3, x: 0, y: 0 }, held = null;
function bench() {
  if (mode === 'full') return full?.bench();
  const dpr = Math.min(devicePixelRatio || 1, 2), W = fc.clientWidth, H = fc.clientHeight; if (!W || !H) return; fc.width = W * dpr; fc.height = H * dpr;
  if (sel && !held) { const c = partBounds(sel), o = bounds(sel.outline), x = Math.min(c.x, Math.max(o.x, c.x - 25)) - 12, y = Math.min(c.y, Math.max(o.y, c.y - 25)) - 12, b = { x, y, w: Math.max(c.x + c.w, Math.min(o.x + o.w, c.x + c.w + 25)) + 12 - x, h: Math.max(c.y + c.h, Math.min(o.y + o.h, c.y + c.h + 25)) + 12 - y }; F.s = Math.min(W / b.w, H / b.h, 7); F.x = W / 2 - (b.x + b.w / 2) * F.s; F.y = H / 2 - (b.y + b.h / 2) * F.s; }
  fx.setTransform(dpr * F.s, 0, 0, dpr * F.s, dpr * F.x, dpr * F.y); const px = 1 / F.s, L = -F.x * px, T = -F.y * px, R = L + W * px, B = T + H * px;
  for (const [step, col] of [[5, '#e3ecee'], [50, '#bfd0d6']]) { fx.beginPath(); for (let x = Math.ceil(L / step) * step; x < R; x += step) { fx.moveTo(x, T); fx.lineTo(x, B); } for (let y = Math.ceil(T / step) * step; y < B; y += step) { fx.moveTo(L, y); fx.lineTo(R, y); } fx.strokeStyle = col; fx.lineWidth = px; fx.stroke(); }
  if (!sel) return;
  const view_ = { x: L, y: T, w: R - L, h: B - T };
  if (sel.art) { fx.globalAlpha = .18; const a = sel.art; fx.save(); fx.translate(a.x, a.y); fx.rotate(a.rot * Math.PI / 180); if (a.flip) fx.scale(-1, 1); fx.drawImage(a.img, -a.w / 2, -a.w * a.ratio / 2, a.w, a.w * a.ratio); fx.restore(); fx.globalAlpha = 1; }
  const path = () => held?.i >= 0 ? trace(fx, sel.outline) : traceCut(fx, sel); // plain outline while a handle is being dragged
  fx.save(); path(); fx.clip('evenodd'); if (sel.clear) checker(fx, view_); paintArt(fx, sel, view_); fx.restore();
  path(); fx.strokeStyle = 'rgba(200,16,46,.22)'; fx.lineWidth = BLEED * 2; fx.save(); fx.globalCompositeOperation = 'destination-over'; fx.stroke(); fx.restore();
  trace(fx, sel.outline); fx.strokeStyle = '#8fa4ae'; fx.lineWidth = px; fx.stroke();
  path(); fx.strokeStyle = '#fff'; fx.lineWidth = 4 * px; fx.stroke(); fx.strokeStyle = '#c8102e'; fx.lineWidth = 1.75 * px; fx.stroke();
  for (const p of sel.outline) { fx.beginPath(); fx.arc(p[0], p[1], 6 * px, 0, 7); fx.fillStyle = '#fff'; fx.fill(); fx.strokeStyle = '#c8102e'; fx.lineWidth = 2 * px; fx.stroke(); }
}
const mm = e => { const r = fc.getBoundingClientRect(); return [(e.clientX - r.left - F.x) / F.s, (e.clientY - r.top - F.y) / F.s]; };
const near = p => sel ? sel.outline.findIndex(q => Math.hypot(q[0] - p[0], q[1] - p[1]) * F.s < 13) : -1;
fc.onpointerdown = e => { if (mode === 'full') return full.down(e); if (!sel) return; const p = mm(e), i = near(p); if (i < 0 && !sel.art) return; held = { i, p }; fc.setPointerCapture(e.pointerId); };
fc.onpointermove = e => {
  if (mode === 'full') return full.drag(e);
  const p = mm(e); if (!held) { fc.style.cursor = near(p) >= 0 ? 'grab' : sel?.art ? 'move' : 'default'; return; }
  if (held.i >= 0) sel.outline[held.i] = [Math.max(-220, Math.min(220, p[0])), Math.max(-220, Math.min(220, p[1]))]; else { sel.art.x += p[0] - held.p[0]; sel.art.y += p[1] - held.p[1]; repaint(sel); }
  held.p = p; bench();
};
fc.onpointerup = fc.onpointercancel = () => { if (mode === 'full') return full.up(); if (!held) return; const i = held.i; held = null; if (i >= 0) reflow(sel); ui(); };
fc.addEventListener('wheel', e => { e.preventDefault(); if (mode === 'full') return full.wheel(e); if (!sel?.art) return; const a = sel.art, p = mm(e), w = Math.max(5, Math.min(500, a.w * Math.exp(-e.deltaY * .0015))), k = w / a.w; a.x = p[0] + (a.x - p[0]) * k; a.y = p[1] + (a.y - p[1]) * k; a.w = w; repaint(sel); panel(); }, { passive: false });
new ResizeObserver(bench).observe(fc);

/* artwork */
function fill(s) { const a = s.art, b = partBounds(s, BLEED); a.rot = 0; a.x = b.x + b.w / 2; a.y = b.y + b.h / 2; a.w = Math.min(500, Math.max(b.w, b.h / a.ratio)); }
async function load(file) {
  if (!file || !sel) return; const s = sel; let img;
  try { img = await picture(file); } catch { $('warn').textContent = `${file.name} could not be opened. Use a PNG, JPG, WebP or SVG.`; return; }
  const w = img.naturalWidth || 300, h = img.naturalHeight || w; s.art = { img, px: w, ratio: h / w, vector: file.type.includes('svg'), flip: false }; fill(s); repaint(s); ui();
}
$('file').onchange = e => { load(e.target.files[0]); e.target.value = ''; };
const fw = $('flatwrap'); fw.ondragover = e => { e.preventDefault(); fw.classList.add('drop'); }; fw.ondragleave = () => fw.classList.remove('drop'); fw.ondrop = e => { e.preventDefault(); fw.classList.remove('drop'); mode === 'full' ? full.add([...e.dataTransfer.files], fullPanel) : load(e.dataTransfer.files[0]); };
const art = f => () => { if (sel?.art) { f(sel.art); repaint(sel); panel(); } };
$('fill').onclick = art(() => fill(sel)); $('flip').onclick = art(a => a.flip = !a.flip); $('clear').onclick = art(() => sel.art = null);
$('size').oninput = art(a => a.w = +$('size').value); $('rot').oninput = art(a => a.rot = +$('rot').value);
$('trim').onchange = e => { sel.trim = e.target.checked; repaint(sel); ui(); };
$('trimall').onchange = e => { for (const s of stickers) { s.trim = e.target.checked; repaint(s); } ui(); };
$('margin').oninput = () => { sel.margin = +$('margin').value; repaint(sel); panel(); };
$('see').onchange = e => { sel.clear = e.target.checked; repaint(sel); ui(); };
$('seeall').onchange = e => { for (const s of stickers) { s.clear = e.target.checked; repaint(s); } ui(); };
$('color').oninput = () => { sel.color = $('color').value; repaint(sel); bench(); }; $('name').oninput = () => { sel.name = $('name').value || 'Sticker'; ui(); };
// grow or shrink the whole outline; past the mask edge it simply gets trimmed
$('area').oninput = () => { if (!sel) return; const k = $('area').value / (sel.area || 100); sel.area = +$('area').value; sel.outline = sel.outline.map(p => p.map(v => v * k)); held = { i: 0 }; bench(); held = null; $('areao').textContent = `${sel.area}%`; };
$('area').onchange = () => { if (sel) { reflow(sel); ui(); } };
$('reset').onclick = () => { sel.area = 100; sel.outline = sel.base.map(p => [...p]); reflow(sel); ui(); };
$('del').onclick = () => { view.drop(sel.id); stickers.splice(stickers.indexOf(sel), 1); sel = stickers[0]; go('parts'); ui(); view.draw(); };
$('move').onclick = () => startPlace('move');
$('mirror').onclick = () => {
  const { o, d } = sel.ray, m = make(sel.name + ' copy', sel.color, [-o[0], o[1], o[2]], [-d[0], d[1], d[2]], mirrorPts(sel.outline)), a = sel.art;
  if (a) m.art = { ...a, x: -a.x, rot: -a.rot }; // placement is mirrored, the image itself is not, so text stays readable
  m.clear = sel.clear; m.trim = sel.trim; m.margin = sel.margin; stickers.push(m); reflow(m); sel = m; ui(); view.yaw = -view.yaw; view.draw();
};

/* full mask tools */
$('fstick').onchange = e => full.setStick(e.target.checked);
$('files').onchange = e => { full.add([...e.target.files], fullPanel); e.target.value = ''; };
$('fcover').onclick = () => full.cover(); $('fflip').onclick = () => { full.sel.flip = !full.sel.flip; full.update(); }; $('fmirror').onclick = () => full.mirror(); $('fdel').onclick = () => full.remove();
$('fup').onclick = () => full.move(1); $('fdown').onclick = () => full.move(-1); $('fmove').onclick = () => startPlace('layer');
for (const [id, k] of [['fsize', 'w'], ['frot', 'rot']]) { $(id).oninput = () => { full.sel[k] = +$(id).value; full.soon(); }; $(id).onchange = () => full.update(); }
$('ftrim').onchange = e => { full.trim = e.target.checked; full.update(); };
$('fmargin').oninput = () => { full.margin = +$('fmargin').value; $('fmargino').textContent = `${full.margin} mm`; clearTimeout(full.mt); full.mt = setTimeout(() => full.update(), 60); };
$('fsee').onchange = e => { full.clear = e.target.checked; full.update(); };
$('fcolor').oninput = () => { full.color = $('fcolor').value; full.repaint(true); bench(); }; $('fcolor').onchange = () => full.update();
$('fseams').onchange = e => { full.seams = e.target.checked; bench(); touch(); };
addEventListener('keydown', e => { if (mode === 'full' && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) full.key(e); });

/* 3D */
function startPlace(mode) { placing = mode; $('gl').classList.add('place'); say(mode === 'add' ? 'Click the mask where the new sticker goes. Esc cancels.' : `Click the new spot for ${mode === 'layer' ? full.sel.name : sel.name}. Esc cancels.`); }
function endPlace() { placing = null; $('gl').classList.remove('place'); help(); }
addEventListener('keydown', e => { if (e.key === 'Escape' && placing) endPlace(); });
function click(x, y) {
  const r = view.ray(x, y), hit = raycast(mask, r.o, r.d);
  if (placing) { if (!hit) return say('That missed the mask. Click on the shell. Esc cancels.');
    if (placing === 'layer') { [full.sel.x, full.sel.y] = full.spot(hit); endPlace(); return full.update(); }
    if (placing === 'add') { sel = make(`Sticker ${stickers.length + 1}`, '#0b4da2', r.o, r.d, oval(25, 25)); stickers.push(sel); } else sel.ray = r; endPlace(); reflow(sel); return open(sel); }
  if (!hit) return;
  if (mode === 'full') { full.sel = full.hit(full.spot(hit)) || null; if (screen === 'type') go('sheet'); return ui(); }
  for (const s of [...stickers].reverse()) { if (!s.on || !s.flat) continue; s.local ??= new Map(Array.from(s.flat.verts, (v, i) => [v, i]));
    const v = [0, 1, 2].map(k => s.local.get(mask.idx[hit.face * 3 + k])); if (v.includes(undefined)) continue;
    const q = [0, 1].map(a => v.reduce((t, i, k) => t + s.flat.uv[i * 2 + a] * hit.bary[k], 0)); if (inside(sample(s.outline), ...q)) return open(s); }
}
const gl = $('gl'); let g = null;
const under = e => { const r = gl.getBoundingClientRect(), a = view.ray(e.clientX - r.left, e.clientY - r.top); return raycast(mask, a.o, a.d); };
const grabbing = e => { if (mode !== 'full' || placing || !full?.sel?.stick) return false; const h = under(e); return !!h && full.grab(h); };
gl.onpointerdown = e => { face.id = null; g = { x: e.clientX, y: e.clientY, m: 0, art: grabbing(e) }; gl.setPointerCapture(e.pointerId); };
gl.onpointermove = e => { if (!g) { if (mode === 'full' && !placing) gl.style.cursor = grabbing(e) ? 'move' : ''; return; } const dx = e.clientX - g.x, dy = e.clientY - g.y; g.m += Math.abs(dx) + Math.abs(dy); g.x = e.clientX; g.y = e.clientY; if (g.m < 5) return; if (g.art) { const h = under(e); if (h) full.pull(h); return; } view.yaw -= dx * .008; view.pitch = Math.max(-.6, Math.min(1.4, view.pitch + dy * .008)); view.draw(); };
gl.onpointerup = e => { if (g && g.m < 5) { const r = gl.getBoundingClientRect(); click(e.clientX - r.left, e.clientY - r.top); } else if (g?.art) full.update(); g = null; };
gl.addEventListener('wheel', e => { e.preventDefault(); view.dist = Math.max(320, Math.min(1200, view.dist * Math.exp(e.deltaY * .001))); view.draw(); }, { passive: false });
$('heat').firstElementChild.onchange = e => { view.heat = e.target.checked; say(view.heat ? 'Blue lies flat. Yellow is about 5% stretch, red 12% or more.' : HELPS[screen]); view.draw(); };

/* output */
const save = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3e4); };
const ready = () => stickers.filter(prints), label = 'Traced mask, size not measured';
const pdf = () => mode === 'full' ? full.print(p => makePDF(p, label)) : makePDF(ready(), label), svg = () => mode === 'full' ? full.trim ? full.print(makeSVG) : full.svg() : makeSVG(ready());
$('pdf').onclick = async () => save(await pdf(), mode === 'full' && !full.trim ? 'full-mask-panels.pdf' : 'mask-stickers.pdf'); $('svg').onclick = async () => save(await svg(), mode === 'full' && !full.trim ? 'full-mask-design.svg' : 'mask-stickers.svg');
for (const b of document.querySelectorAll('[data-m]')) b.onclick = () => setMode(b.dataset.m);
for (const e of document.querySelectorAll('.sil')) e.setAttribute('d', silhouette());
$('back').onclick = back; $('add').onclick = () => startPlace('add');

/* saving: every change lands in the browser's own storage a moment later */
let live = false, timer = 0, last = '', blank = '';
const status = (t, bad) => { $('saved').textContent = t; $('saved').classList.toggle('bad', !!bad); };
function snapshot() {
  const pics = new Map(), pic = img => { const { key, blob } = tag(img); pics.set(key, blob); return key; }, f = full || stash;
  const list = stickers.map(({ name, color, clear, trim, margin, ray, outline, base, on, area, art }) => ({ name, color, clear: clear || undefined, trim: trim || undefined, margin, ray: { o: [...ray.o], d: [...ray.d] }, outline, base, on, area, art: art && { ...art, img: pic(art.img) } }));
  const design = { stickers: list, full: f && { color: f.color, clear: f.clear || undefined, trim: f.trim || undefined, margin: f.margin === MARGIN ? undefined : f.margin, seams: f.seams, layers: f.layers.map(({ id, geo, img, ...l }) => ({ ...l, img: pic(img) })) } };
  return { design: JSON.stringify(design), text: JSON.stringify({ v: 1, at: screen === 'type' ? 'type' : mode, ...design }), pics };
}
const isBlank = d => d === blank || d === blank.replace('"full":null', '"full":{"color":"#ffffff","seams":true,"layers":[]}');
function touch() { if (!live) return; clearTimeout(timer); timer = setTimeout(keep, 300); }
async function keep() {
  clearTimeout(timer); if (!live) return; const s = snapshot(); $('fresh').hidden = isBlank(s.design); if (s.text === last) return; const before = last; last = s.text;
  try { await write(s.text, s.pics); if (last === s.text) status(isBlank(s.design) ? '' : 'Saved'); } catch (e) { if (last === s.text) last = before; status(e?.name === 'QuotaExceededError' ? 'Not saved: storage is full' : 'Not saved', true); }
}
addEventListener('visibilitychange', () => { if (document.hidden) keep(); }); addEventListener('pagehide', keep);
$('fresh').onclick = async () => { // two clicks, because it cannot be undone
  const b = $('fresh'); if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Click again to delete the whole design'; setTimeout(() => { delete b.dataset.sure; b.textContent = 'Start over'; }, 4000); return; }
  live = false; clearTimeout(timer); try { await wipe(); location.reload(); } catch { live = true; status('Could not delete the design', true); }
};
async function start() {
  blank = snapshot().design; let got = null, ok = true;
  try { got = await read(); } catch (e) { console.warn('No saved design:', e); ok = false; }
  if (got) { const { stickers: list, full: f } = got.data; stickers.splice(0, stickers.length, ...list.map(s => ({ ...s, id: nid++ }))); stash = f && { ...f, layers: f.layers.map(l => ({ ...l, id: Math.random() })) }; }
  sel = stickers[0]; go('type'); help(); loadMask(); if (got && got.data.at !== 'type') await setMode(got.data.at);
  if (!ok) return status('This window can’t save designs', true);
  const s = snapshot(); live = true; last = got && !got.missing ? s.text : ''; $('fresh').hidden = isBlank(s.design);
  if (got?.missing) status(`${got.missing} saved image${got.missing > 1 ? 's' : ''} could not be opened`, true); else { if (got && !isBlank(s.design)) status('Saved'); touch(); }
}

try { view = new View(gl); start().catch(e => { say(e.message); throw e; }); } catch (e) { say(e.message); throw e; }
window.crease = { stickers, load, pdf, svg, setMode, get full() { return full; }, select: i => open(stickers[i], true), back, view };
