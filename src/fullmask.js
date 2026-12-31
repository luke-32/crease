// Full mask mode: the whole shell unfolded into one design sheet (plus the back plate next to it).
// The sheet is for designing. It is far too distorted to print, so printing warps the design onto the
// low-stretch panels instead: sheet position -> mask -> panel. That is why artwork meets at the seams.
import { curve } from './traced.js';
import { cutLoops, flatten, raycast } from './flatten.js';
import { drawDecal } from './decal.js';

const oval = r => Array.from({ length: 24 }, (_, i) => [r * Math.cos(i / 24 * 6.28319), r * Math.sin(i / 24 * 6.28319)]);
const DEG = 180 / Math.PI, CENTRE = [0, -10, -40], SCALE = .68; // mm per template pixel, so sheet mm are close to mask mm
// The usual flat goalie template, right half, measured from the middle of the face opening (x, up).
const OUTER = [[0, 357], [69, 352], [129, 335], [189, 302], [239, 255], [274, 200], [289, 150], [291, 115], [299, 105], [320, 92], [323, 55], [317, -10], [304, -68], [293, -91], [262, -105], [218, -121], [172, -143], [122, -178], [72, -209], [39, -220], [0, -225]];
const INNER = [[0, 77], [89, 75], [127, 69], [138, 53], [133, 20], [123, -10], [109, -33], [74, -55], [34, -75], [0, -85]];
const polar = pts => curve(pts.map(([x, y]) => [Math.atan2(y, x) * DEG, Math.hypot(x, y) * SCALE]).sort((a, b) => a[0] - b[0]).flatMap((p, i, l) => i === 1 ? [p] : i === 0 ? [[-180 - l[1][0], l[1][1]], p] : i === l.length - 1 ? [p, [180 - l[i - 1][0], l[i - 1][1]]] : [p])); // mirrored ends: no kink on the centre line
// which angle on the mask's rear edge lands at which angle of the template (ear corners to ear corners)
const TURN = curve([[-90, -90], [-69.5, -65], [-52, -40], [-27, -17.5], [0, 0], [30, 16], [38, 21.6], [62, 50], [90, 90]]);

// Let artwork keep its shape: every triangle wants to be a plain scaled + turned copy of itself on the mask,
// while each point is held loosely to its place in the template (hold: higher = closer to the template).
function relax(mesh, uv, hold, rounds = 14, sweeps = 14) {
  const I = mesh.idx, p = mesh.pos, V = p.length / 3, T = I.length / 3, L = new Float64Array(T * 3), W = new Float64Array(T * 3), sum = new Float64Array(V), pin = uv.slice(0, V * 2), tx = new Float64Array(V * 2), deg = new Uint32Array(V + 1);
  for (let t = 0; t < T; t++) { // flat copy of each triangle: (0,0) (l,0) (x,y); y points down on the sheet
    const [a, b, c] = [I[t * 3] * 3, I[t * 3 + 1] * 3, I[t * 3 + 2] * 3], e = [0, 1, 2].map(k => p[b + k] - p[a + k]), g = [0, 1, 2].map(k => p[c + k] - p[a + k]), l = Math.hypot(...e) || 1e-6, x = (e[0] * g[0] + e[1] * g[1] + e[2] * g[2]) / l, y = Math.sqrt(Math.max(1e-8, g[0] ** 2 + g[1] ** 2 + g[2] ** 2 - x * x));
    L.set([l, x, -y], t * 3); const cot = v => Math.max(.05, Math.min(4, v)); W.set([cot((x * (x - l) + y * y) / (l * y)), cot(x / y), cot((l - x) / y)], t * 3); // opposite edges ab, bc, ca
    for (let k = 0; k < 3; k++) { const i = I[t * 3 + k], j = I[t * 3 + (k + 1) % 3]; sum[i] += W[t * 3 + k]; sum[j] += W[t * 3 + k]; deg[i + 1] += 1; deg[j + 1] += 1; }
  }
  for (let i = 0; i < V; i++) deg[i + 1] += deg[i]; const at = deg.slice(), nb = new Uint32Array(deg[V]), nw = new Float64Array(deg[V]);
  for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) { const i = I[t * 3 + k], j = I[t * 3 + (k + 1) % 3], w = W[t * 3 + k]; nb[at[i]] = j; nw[at[i]++] = w; nb[at[j]] = i; nw[at[j]++] = w; }
  for (let r = 0; r < rounds; r++) {
    tx.fill(0);
    for (let t = 0; t < T; t++) {
      const q = t * 3, v = [I[q], I[q + 1], I[q + 2]], l = L[q], x = L[q + 1], y = L[q + 2], E = [[l, 0], [x - l, y], [-x, -y]]; let c = 0, s = 0, n = 0;
      for (let k = 0; k < 3; k++) { const i = v[k] * 2, j = v[(k + 1) % 3] * 2, du = uv[j] - uv[i], dv = uv[j + 1] - uv[i + 1], w = W[q + k], [ex, ey] = E[k]; c += w * (ex * du + ey * dv); s += w * (ex * dv - ey * du); n += w * (ex * ex + ey * ey); }
      c /= n; s /= n;
      for (let k = 0; k < 3; k++) { const i = v[k] * 2, j = v[(k + 1) % 3] * 2, w = W[q + k], [ex, ey] = E[k], X = w * (c * ex - s * ey), Y = w * (s * ex + c * ey); tx[i] -= X; tx[i + 1] -= Y; tx[j] += X; tx[j + 1] += Y; }
    }
    for (let z = 0; z < sweeps; z++) for (let i = 0; i < V; i++) { let X = tx[i * 2] + hold * pin[i * 2], Y = tx[i * 2 + 1] + hold * pin[i * 2 + 1]; for (let k = deg[i]; k < deg[i + 1]; k++) { X += nw[k] * uv[nb[k] * 2]; Y += nw[k] * uv[nb[k] * 2 + 1]; } uv[i * 2] = X / (sum[i] + hold); uv[i * 2 + 1] = Y / (sum[i] + hold); }
  }
}

export function unfold(mask, hold = .015) {
  const V = mask.shell.v, N = mask.pos.length / 3, uv = new Float32Array(N * 2);
  const angles = i => { const x = mask.pos[i * 3], y = mask.pos[i * 3 + 1] - CENTRE[1], z = mask.pos[i * 3 + 2] - CENTRE[2]; return [Math.atan2(y, Math.abs(x)) * DEG, Math.atan2(Math.hypot(x, y), z) * DEG]; };
  // 1. find the face opening and the rear edge: the two longest edge loops
  const rings = mask.rings, mean = l => l.reduce((s, i) => s + angles(i)[1], 0) / l.length, [open, rear] = rings.slice(0, 2).sort((a, b) => mean(a) - mean(b));
  const table = l => { const sum = new Float64Array(181), n = new Float64Array(181); for (const i of l) { const [a, t] = angles(i), k = Math.round(a) + 90; sum[k] += t; n[k]++; } return curve([...sum].map((s, k) => [k - 90, s / n[k]]).filter(r => isFinite(r[1]))); };
  const t0 = table(open), t1 = table(rear), r0 = polar(INNER), r1 = polar(OUTER);
  // 2. slide every point between the template's opening and its outline
  for (let i = 0; i < V; i++) {
    const [a, t] = angles(i), s = (t - t0(a)) / (t1(a) - t0(a)), b = (a + (TURN(a) - a) * s) / DEG, r = r0(b * DEG) * (1 - s) + r1(b * DEG) * s;
    uv[i * 2] = Math.cos(b) * r * Math.sign(mask.pos[i * 3] || 1); uv[i * 2 + 1] = -Math.sin(b) * r;
  }
  // vents stay closed here, otherwise the holes soak up the change and collapse
  const J = [...mask.idx.subarray(0, mask.shell.t * 3), ...mask.fill];
  const flat = Float64Array.from(uv.subarray(0, V * 2)); relax({ pos: mask.pos.subarray(0, V * 3), idx: J }, flat, hold); uv.set(flat);
  let folds = 0; const I = mask.idx; for (let t = 0; t < mask.shell.t * 3; t += 3) { const [a, b, c] = [I[t] * 2, I[t + 1] * 2, I[t + 2] * 2]; if ((uv[b] - uv[a]) * (uv[c + 1] - uv[a + 1]) - (uv[b + 1] - uv[a + 1]) * (uv[c] - uv[a]) >= 0) folds++; }

  // 3. back plate, laid out to the right of the shell
  let x1 = -1e9, y1 = -1e9; for (let i = 0; i < mask.shell.v; i++) { x1 = Math.max(x1, uv[i * 2]); y1 = Math.max(y1, uv[i * 2 + 1]); }
  const pl = flatten(mask, raycast(mask, [0, 45, -400], [0, 0, 1]), oval(170)); let px0 = 1e9, py1 = -1e9; for (let i = 0; i < pl.verts.length; i++) { px0 = Math.min(px0, pl.uv[i * 2]); py1 = Math.max(py1, pl.uv[i * 2 + 1]); }
  pl.verts.forEach((v, i) => { uv[v * 2] = pl.uv[i * 2] + x1 + 60 - px0; uv[v * 2 + 1] = pl.uv[i * 2 + 1] + y1 - py1; });

  const verts = Uint32Array.from({ length: N }, (_, i) => i), big = [[-2e3, -2e3], [2e3, -2e3], [2e3, 2e3], [-2e3, 2e3]];
  const { loops } = cutLoops({ tri: mask.idx }, uv, big);
  const pts = loops.flat(), xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), lo = [xs, ys].map(a => a.reduce((m, v) => Math.min(m, v))), hi = [xs, ys].map(a => a.reduce((m, v) => Math.max(m, v)));
  return { verts, tri: mask.idx, uv, heat: new Float32Array(N), loops, box: { x: lo[0] - 4, y: lo[1] - 4, w: hi[0] - lo[0] + 8, h: hi[1] - lo[1] + 8 }, shellRight: x1, info: { folds, rings: rings.map(r => r.length).slice(0, 4) } };
}

export function drawLayer(ctx, l) { const h = l.w * l.ratio; ctx.save(); ctx.translate(l.x, l.y); ctx.rotate(l.rot * Math.PI / 180); if (l.flip) ctx.scale(-1, 1); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(l.img, -l.w / 2, -h / 2, l.w, h); ctx.restore(); }
export function drawDesign(full, layers, color, ppm, cv = document.createElement('canvas'), print, under) { // under: paint the base only inside this path
  const b = full.box; cv.width = Math.round(b.w * ppm); cv.height = Math.round(b.h * ppm); const x = cv.getContext('2d');
  if (color && !under) { x.fillStyle = color; x.fillRect(0, 0, cv.width, cv.height); } x.scale(cv.width / b.w, cv.height / b.h); x.translate(-b.x, -b.y); if (color && under) { x.fillStyle = color; x.fill(under); }
  for (const l of layers) if (l.on) l.stick ? drawDecal(x, l, ppm, print) : drawLayer(x, l); return cv;
}

// Past the mask edge there is no surface. Give every empty pixel the colour of the nearest painted one, so the bleed has no gaps.
function spill(x, w, h, reach, there) { // reach: how far out, in pixels
  const R = reach * reach, im = x.getImageData(0, 0, w, h), px = new Uint32Array(im.data.buffer), near = new Int32Array(w * h).fill(-1), on = there || px, solid = i => on[i] >>> 24 === 255;
  for (let r = 0, i = 0; r < h; r++) for (let c = 0; c < w; c++, i++) if (solid(i) && (!c || solid(i - 1)) && (c === w - 1 || solid(i + 1)) && (!r || solid(i - w)) && (r === h - 1 || solid(i + w))) near[i] = i; // the outermost pixel can be half base colour, so it does not count
  const pull = (i, c, r, j) => { const n = near[j]; if (n < 0) return; const m = near[i], a = n % w - c, b = (n / w | 0) - r; if (a * a + b * b > R) return; if (m < 0) near[i] = n; else { const p = m % w - c, q = (m / w | 0) - r; if (a * a + b * b < p * p + q * q) near[i] = n; } };
  for (const s of [1, -1]) for (let k = 0; k < h; k++) { // down, then up; each row both ways
    const r = s > 0 ? k : h - 1 - k, o = r * w, up = k > 0;
    for (let c = 0; c < w; c++) { const i = o + c; if (near[i] === i) continue; if (c) pull(i, c, r, i - 1); if (up) { pull(i, c, r, i - s * w); if (c) pull(i, c, r, i - s * w - 1); if (c < w - 1) pull(i, c, r, i - s * w + 1); } }
    for (let c = w - 2; c >= 0; c--) { const i = o + c; if (near[i] !== i) pull(i, c, r, i + 1); }
  }
  for (let i = 0; i < px.length; i++) if (near[i] >= 0 && near[i] !== i) px[i] = px[near[i]]; // sources never change, so order does not matter
  x.putImageData(im, 0, 0);
}

// Draws one printable panel by pulling the design through the mask (GPU, full print resolution).
export class Warper {
  constructor(full, design, clear) {
    const cv = this.cv = document.createElement('canvas'), gl = this.gl = cv.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true }), pr = this.pr = gl.createProgram(); this.full = full;
    for (const [t, s] of [[gl.VERTEX_SHADER, `#version 300 es\nin vec2 p,uv; uniform vec4 b,d; out vec2 v; void main(){ v=(uv-d.xy)/d.zw; vec2 q=(p-b.xy)/b.zw*2.-1.; gl_Position=vec4(q.x,-q.y,0.,1.); }`], [gl.FRAGMENT_SHADER, `#version 300 es\nprecision highp float; in vec2 v; uniform sampler2D t; uniform float solid; out vec4 o; void main(){ o=solid>.5?vec4(1.):texture(t,v); }`]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(pr, h); }
    gl.bindAttribLocation(pr, 0, 'p'); gl.bindAttribLocation(pr, 1, 'uv'); gl.linkProgram(pr); gl.useProgram(pr);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.buf = [gl.createBuffer(), gl.createBuffer(), gl.createBuffer()]; if (design) this.load(design, clear);
  }
  load(design, clear) { const { gl } = this; this.clear = clear; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, design); gl.generateMipmap(gl.TEXTURE_2D); return this; }
  mesh(flat, box, w, h) { // returns draw(solid): the design, or just where there is surface
    const { gl, cv, pr, full } = this, uv = new Float32Array(flat.verts.length * 2); flat.verts.forEach((v, i) => { uv[i * 2] = full.uv[v * 2]; uv[i * 2 + 1] = full.uv[v * 2 + 1]; });
    cv.width = w; cv.height = h; gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    [flat.uv, uv].forEach((d, i) => { gl.bindBuffer(gl.ARRAY_BUFFER, this.buf[i]); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 2, gl.FLOAT, false, 0, 0); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buf[2]); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, flat.tri, gl.DYNAMIC_DRAW);
    gl.uniform4f(gl.getUniformLocation(pr, 'b'), box.x, box.y, box.w, box.h); gl.uniform4f(gl.getUniformLocation(pr, 'd'), full.box.x, full.box.y, full.box.w, full.box.h);
    return solid => { gl.clear(gl.COLOR_BUFFER_BIT); gl.uniform1f(gl.getUniformLocation(pr, 'solid'), solid); gl.drawElements(gl.TRIANGLES, flat.tri.length, gl.UNSIGNED_INT, 0); return cv; };
  }
  panel(flat, box, w, h) {
    const cv = this.cv, draw = this.mesh(flat, box, w, h); draw(0);
    const out = document.createElement('canvas'); out.width = w; out.height = h; const x = out.getContext('2d', { willReadFrequently: true }); x.drawImage(cv, 0, 0);
    let there = null; if (this.clear) { // transparent artwork is not the same as no surface, so ask separately where the surface is
      draw(1); const c = document.createElement('canvas'); c.width = w; c.height = h; const y = c.getContext('2d', { willReadFrequently: true }); y.drawImage(cv, 0, 0); there = new Uint32Array(y.getImageData(0, 0, w, h).data.buffer);
    }
    spill(x, w, h, 6 * w / box.w, there); return out;
  }
  free() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}

// Simplified outline of the sheet for the mode cards.
export const silhouette = () => { const d = pts => { const q = [...pts.map(([x, y]) => [x, -y]), ...pts.slice(1, -1).reverse().map(([x, y]) => [-x, -y])]; return `M${q.map(p => p.join(' ')).join('L')}Z`; }; return d(OUTER) + d(INNER); };
