// "True on mask" images: each one is laid on its own small flattened piece of the mask, so it keeps its shape there.
// The sheet then shows it bent. An image still lives at a sheet position (x, y); that point is its anchor on the mask.
import { flatten, cutLoops } from './flatten.js';

const S = 12, cell = v => Math.floor(v / S);
export function locate(full, x, y) { // sheet point -> triangle of the mask
  const { uv, tri } = full;
  if (!full.grid) { const g = full.grid = new Map(); for (let t = 0; t < tri.length; t += 3) { const X = [0, 1, 2].map(k => uv[tri[t + k] * 2]), Y = [0, 1, 2].map(k => uv[tri[t + k] * 2 + 1]); for (let i = cell(Math.min(...X)); i <= cell(Math.max(...X)); i++) for (let j = cell(Math.min(...Y)); j <= cell(Math.max(...Y)); j++) { const k = i * 1e4 + j; g.has(k) ? g.get(k).push(t) : g.set(k, [t]); } } }
  for (const t of full.grid.get(cell(x) * 1e4 + cell(y)) || []) { const b = bary(uv, tri[t], tri[t + 1], tri[t + 2], x, y); if (b) return { face: t / 3, bary: b }; }
  return null;
}
function bary(uv, a, b, c, x, y) {
  const ax = uv[a * 2], ay = uv[a * 2 + 1], ux = uv[b * 2] - ax, uy = uv[b * 2 + 1] - ay, vx = uv[c * 2] - ax, vy = uv[c * 2 + 1] - ay, d = ux * vy - uy * vx; if (Math.abs(d) < 1e-9) return null;
  const s = ((x - ax) * vy - (y - ay) * vx) / d, t = (ux * (y - ay) - uy * (x - ax)) / d; return s < -1e-6 || t < -1e-6 || s + t > 1 + 1e-6 ? null : [1 - s - t, s, t];
}
const circle = r => Array.from({ length: 40 }, (_, i) => [r * Math.cos(i * Math.PI / 20), r * Math.sin(i * Math.PI / 20)]);

export function fit(full, mask, l, quick) { // (re)build the piece of mask under the image
  const need = Math.hypot(l.w, l.w * l.ratio) / 2, g = l.geo;
  if (g && g.x === l.x && g.y === l.y && g.R >= need + g.reach && (quick || (!g.quick && g.R < (need + g.reach) * 1.1 + 2))) return g;
  let h = locate(full, l.x, l.y), off = [0, 0];
  if (!h) { // the middle is off the mask: hang it from the nearest edge
    let best = 1e9, v = 0; for (let i = 0; i < full.uv.length / 2; i++) { const d = Math.hypot(full.uv[i * 2] - l.x, full.uv[i * 2 + 1] - l.y); if (d < best) { best = d; v = i; } }
    const at = mask.idx.indexOf(v), k = at % 3; h = { face: (at - k) / 3, bary: [0, 1, 2].map(i => +(i === k)) }; off = [l.x - full.uv[v * 2], l.y - full.uv[v * 2 + 1]];
  }
  h.p = [0, 1, 2].map(a => h.bary.reduce((s, w, k) => s + w * mask.pos[mask.idx[h.face * 3 + k] * 3 + a], 0));
  const reach = Math.hypot(...off), R = (need + reach) * (quick ? 1.15 : 1.04) + 1, f = flatten(mask, h, circle(R), undefined, quick);
  // 0 degrees = upright on the mask. Over the crown "up" gradually becomes "towards the back", so it never flips there.
  const at3 = (arr, v) => [arr[v * 3], arr[v * 3 + 1], arr[v * 3 + 2]], dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], unit = p => { const k = Math.hypot(...p) || 1; return p.map(v => v / k); };
  const near = []; f.verts.forEach((v, i) => { if (f.uv[i * 2] ** 2 + f.uv[i * 2 + 1] ** 2 < 625) near.push(i); });
  const N = unit(near.reduce((p, i) => at3(mask.nor, f.verts[i]).map((v, k) => v + p[k]), [0, 0, 0])), k = Math.max(0, Math.min(1, (N[1] - .5) / .4)), hint = [0, 1, f.verts[0] < mask.shell.v ? -3 * k * k * (3 - 2 * k) : 0], nh = dot(N, hint), up = unit(hint.map((v, i) => v - N[i] * nh)), right = [up[1] * N[2] - up[2] * N[1], up[2] * N[0] - up[0] * N[2], up[0] * N[1] - up[1] * N[0]];
  let c = 0, s = 0; for (const i of near) { const q = at3(mask.pos, f.verts[i]).map((v, k) => v - h.p[k]), x = f.uv[i * 2], y = f.uv[i * 2 + 1], u = dot(q, right), w = -dot(q, up); c += x * u + y * w; s += x * w - y * u; }
  const n = Math.hypot(c, s) || 1; c /= n; s /= n; for (let i = 0; i < f.uv.length; i += 2) { const x = f.uv[i], y = f.uv[i + 1]; f.uv[i] = x * c - y * s; f.uv[i + 1] = x * s + y * c; }
  const sheet = new Float32Array(f.uv.length); f.verts.forEach((v, i) => { sheet[i * 2] = full.uv[v * 2]; sheet[i * 2 + 1] = full.uv[v * 2 + 1]; });
  return l.geo = { x: l.x, y: l.y, R, reach, off, quick, uv: f.uv, tri: f.tri, sheet, verts: f.verts, stretch: f.stretch, flips: f.flips };
}
const turn = (l, x, y, k = 1) => { const a = l.rot * Math.PI / 180 * k; return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]; };
export function toImage(full, l, x, y) { // sheet point -> mm from the middle of the image
  const g = l.geo, h = locate(full, x, y); if (!h) return [1e9, 1e9]; g.map ??= new Map(Array.from(g.verts, (v, i) => [v, i])); let u = 0, w = 0;
  for (let k = 0; k < 3; k++) { const i = g.map.get(full.tri[h.face * 3 + k]); if (i === undefined) return [1e9, 1e9]; u += h.bary[k] * g.uv[i * 2]; w += h.bary[k] * g.uv[i * 2 + 1]; }
  return turn(l, u - g.off[0], w - g.off[1], -1);
}
export function toSheet(l, x, y) { // and back
  const g = l.geo, [dx, dy] = turn(l, x, y), u = dx + g.off[0], w = dy + g.off[1], T = g.tri;
  for (let t = 0; t < T.length; t += 3) { const b = bary(g.uv, T[t], T[t + 1], T[t + 2], u, w); if (b) return [0, 1].map(a => b.reduce((s, q, k) => s + q * g.sheet[T[t + k] * 2 + a], 0)); }
  return [l.x + dx, l.y + dy]; // this corner hangs over the edge
}
export function outline(l) { // the image border as it runs on the sheet
  const g = l.geo, key = `${l.w},${l.rot}`; if (g.key === key) return g.line; const w = l.w / 2, h = w * l.ratio, rect = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => turn(l, x, y).map((v, i) => v + g.off[i])), p = g.line = new Path2D();
  for (const s of cutLoops(g, g.uv, rect).src) { s.forEach(([i, j, t], k) => { const q = [0, 1].map(a => g.sheet[i * 2 + a] * (1 - t) + g.sheet[j * 2 + a] * t); k ? p.lineTo(...q) : p.moveTo(...q); }); p.closePath(); } g.key = key; return p;
}

let gpu = null; // one GPU canvas that bends images onto the sheet
function setup() {
  const cv = document.createElement('canvas'), gl = cv.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true }), pr = gl.createProgram();
  for (const [t, s] of [[gl.VERTEX_SHADER, `#version 300 es\nin vec2 p,uv; uniform vec4 b; out vec2 v; void main(){ v=uv; vec2 q=(p-b.xy)/b.zw*2.-1.; gl_Position=vec4(q.x,-q.y,0.,1.); }`], [gl.FRAGMENT_SHADER, `#version 300 es\nprecision highp float; in vec2 v; uniform sampler2D t; out vec4 o; void main(){ vec2 e=min(v,1.-v)/max(fwidth(v),vec2(1e-6)); o=texture(t,v)*clamp(min(e.x,e.y)+.5,0.,1.); }`]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(pr, h); }
  gl.bindAttribLocation(pr, 0, 'p'); gl.bindAttribLocation(pr, 1, 'uv'); gl.linkProgram(pr); gl.useProgram(pr); cv.addEventListener('webglcontextlost', () => gpu = null);
  return { cv, gl, b: gl.getUniformLocation(pr, 'b'), buf: [0, 0, 0].map(() => gl.createBuffer()), tex: new Map(), max: Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)) };
}
export function forget(img) { const t = gpu?.tex.get(img); if (t) { gpu.gl.deleteTexture(t); gpu.tex.delete(img); } }
function texture(l) {
  const { gl, tex, max } = gpu; if (tex.has(l.img)) return gl.bindTexture(gl.TEXTURE_2D, tex.get(l.img));
  const big = Math.max(1, l.ratio), side = l.vector ? 3000 : Math.min(max, l.px * big), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(side / big)); c.height = Math.max(1, Math.round(side / big * l.ratio)); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(l.img, 0, 0, c.width, c.height);
  const t = gl.createTexture(); tex.set(l.img, t); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
}
export function drawDecal(ctx, l, ppm, spread) { // ctx is in sheet mm
  gpu ??= setup(); const { gl, cv, buf } = gpu, g = l.geo, n = g.uv.length / 2, tc = new Float32Array(n * 2), a = -l.rot * Math.PI / 180, co = Math.cos(a), si = Math.sin(a), h = l.w * l.ratio;
  for (let i = 0; i < n; i++) { const x = g.uv[i * 2] - g.off[0], y = g.uv[i * 2 + 1] - g.off[1]; tc[i * 2] = (x * co - y * si) / l.w * (l.flip ? -1 : 1) + .5; tc[i * 2 + 1] = (x * si + y * co) / h + .5; }
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const T = []; // only the triangles the image touches
  for (let t = 0; t < g.tri.length; t += 3) { const v = [g.tri[t], g.tri[t + 1], g.tri[t + 2]]; if ([0, 1].some(k => v.every(i => tc[i * 2 + k] < 0) || v.every(i => tc[i * 2 + k] > 1))) continue; T.push(...v); for (const i of v) { const x = g.sheet[i * 2], y = g.sheet[i * 2 + 1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
  if (!T.length) return; x0 -= 1; y0 -= 1; const W = Math.ceil((x1 + 1 - x0) * ppm), H = Math.ceil((y1 + 1 - y0) * ppm);
  cv.width = W; cv.height = H; gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); texture(l);
  [g.sheet, tc].forEach((d, i) => { gl.bindBuffer(gl.ARRAY_BUFFER, buf[i]); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 2, gl.FLOAT, false, 0, 0); });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf[2]); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(T), gl.DYNAMIC_DRAW); gl.uniform4f(gpu.b, x0, y0, W / ppm, H / ppm); gl.drawElements(gl.TRIANGLES, T.length, gl.UNSIGNED_INT, 0);
  let out = cv; if (spread) { // print: grow by a hair, or the base colour would leak in along the mask edge
    out = document.createElement('canvas'); out.width = W; out.height = H; const x = out.getContext('2d'); x.drawImage(cv, 0, 0); x.globalCompositeOperation = 'destination-over'; for (let i = 0; i < 8; i++) x.drawImage(cv, Math.cos(i * Math.PI / 4) * 1.5, Math.sin(i * Math.PI / 4) * 1.5);
  }
  ctx.drawImage(out, x0, y0, W / ppm, H / ppm);
}
