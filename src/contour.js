// Finds the cut line around artwork: grow the picture by a margin, round off tight corners, fill holes, stay on the sticker.
export const PPM = 4;
export const MARGIN = 2;
const ROUND = 1.5; // mm: gaps and inner corners tighter than this are bridged, so a blade can follow the line

function dist(on, w, h) { // distance in pixels from every pixel to the nearest one that is on
  const INF = w + h, g = new Int32Array(w * h), out = new Float32Array(w * h), s = new Int32Array(w), t = new Int32Array(w);
  for (let x = 0; x < w; x++) g[x] = on[x] ? 0 : INF;
  for (let i = w; i < g.length; i++) g[i] = on[i] ? 0 : g[i - w] + 1;
  for (let i = g.length - w - 1; i >= 0; i--) if (g[i + w] < g[i]) g[i] = g[i + w] + 1;
  for (let y = 0; y < h; y++) { // lower envelope of parabolas along each row
    const o = y * w, f = (x, i) => (x - i) * (x - i) + g[o + i] * g[o + i]; let q = 0; s[0] = t[0] = 0;
    for (let u = 1; u < w; u++) { while (q >= 0 && f(t[q], s[q]) > f(t[q], u)) q--; if (q < 0) { q = 0; s[0] = u; } else { const i = s[q], k = 1 + Math.floor((u * u - i * i + g[o + u] * g[o + u] - g[o + i] * g[o + i]) / (2 * (u - i))); if (k < w) { q++; s[q] = u; t[q] = k; } } }
    for (let u = w - 1; u >= 0; u--) { out[o + u] = Math.sqrt(f(u, s[q])); if (u === t[q]) q--; }
  }
  return out;
}
const area = l => l.reduce((A, p, i) => { const q = l[(i + 1) % l.length]; return A + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
const holds = (l, [x, y]) => { let r = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if ((l[i][1] > y) !== (l[j][1] > y) && x < (l[j][0] - l[i][0]) * (y - l[i][1]) / (l[j][1] - l[i][1]) + l[i][0]) r = !r; return r; };
function thin(l, tol) { // fewer points, same shape
  const keep = new Uint8Array(l.length), far = l.reduce((b, p, i) => Math.hypot(p[0] - l[0][0], p[1] - l[0][1]) > Math.hypot(l[b][0] - l[0][0], l[b][1] - l[0][1]) ? i : b, 0), P = [...l, l[0]], todo = [[0, far], [far, l.length]]; keep[0] = keep[far] = 1;
  while (todo.length) { const [a, b] = todo.pop(), [ax, ay] = P[a], dx = P[b][0] - ax, dy = P[b][1] - ay, n = Math.hypot(dx, dy) || 1; let m = tol, k = -1; for (let i = a + 1; i < b; i++) { const d = Math.abs((P[i][0] - ax) * dy - (P[i][1] - ay) * dx) / n; if (d > m) { m = d; k = i; } } if (k > 0) { keep[k] = 1; todo.push([a, k], [k, b]); } }
  return l.filter((_, i) => keep[i]);
}
export function contour(art, there, w, h, box, margin) { // art: opacity 0-255, there: 1 where the sticker has surface
  const n = w * h, on = new Uint8Array(n), off = new Uint8Array(n); let any = false; for (let i = 0; i < n; i++) { if (art[i] > 25 && there[i]) { on[i] = 1; any = true; } if (!there[i]) off[i] = 1; } if (!any) return [];
  // the 1.5 px make up for distances being measured between pixel centres
  const c = ROUND * PPM, grown = dist(on, w, h), gap = new Uint8Array(n); for (let i = 0; i < n; i++) if (grown[i] > margin * PPM + c - 1.5) gap[i] = 1;
  const f = dist(gap, w, h), edge = dist(off, w, h); for (let i = 0; i < n; i++) f[i] = Math.min(f[i] - c, edge[i] - .5) || 1e-6;
  const next = new Map(), at = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? -1 : f[y * w + x], W = w + 2;
  const H = (x, y) => { const a = at(x, y), b = at(x + 1, y); return [((y + 1) * W + x + 1) * 2, x + a / (a - b), y]; }, V = (x, y) => { const a = at(x, y), b = at(x, y + 1); return [((y + 1) * W + x + 1) * 2 + 1, x, y + a / (a - b)]; };
  for (let y = -1; y < h; y++) for (let x = -1; x < w; x++) { // marching squares, inside always on the same hand
    const k = (at(x, y) > 0 ? 1 : 0) | (at(x + 1, y) > 0 ? 2 : 0) | (at(x + 1, y + 1) > 0 ? 4 : 0) | (at(x, y + 1) > 0 ? 8 : 0); if (!k || k === 15) continue;
    const T = () => H(x, y), B = () => H(x, y + 1), L = () => V(x, y), R = () => V(x + 1, y);
    for (const [a, b] of { 1: [[T, L]], 2: [[R, T]], 3: [[R, L]], 4: [[B, R]], 5: [[T, L], [B, R]], 6: [[B, T]], 7: [[B, L]], 8: [[L, B]], 9: [[T, B]], 10: [[R, T], [L, B]], 11: [[R, B]], 12: [[L, R]], 13: [[T, R]], 14: [[L, T]] }[k]) { const p = a(); next.set(p[0], [p, b()[0]]); }
  }
  let loops = []; while (next.size) { const l = []; let k = next.keys().next().value; while (next.has(k)) { const [p, to] = next.get(k); next.delete(k); l.push([p[1], p[2]]); k = to; } if (l.length > 8) loops.push(l); }
  loops = loops.filter(l => Math.abs(area(l)) > 3 * PPM * PPM).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a))); loops = loops.filter((l, i) => !loops.slice(0, i).some(o => holds(o, l[0]))); // outer lines only: holes stay part of the sticker
  return loops.map(l => {
    for (let z = 0; z < 3; z++) l = l.map((p, i) => { const a = l[(i + l.length - 1) % l.length], b = l[(i + 1) % l.length]; return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4]; });
    return thin(l, .04 * PPM).map(([x, y]) => [box.x + (x + .5) * box.w / w, box.y + (y + .5) * box.h / h]);
  });
}
export function raster(box, draw) { // opacity of a drawing, at tracing resolution
  const c = document.createElement('canvas'); c.width = Math.ceil(box.w * PPM); c.height = Math.ceil(box.h * PPM); const x = c.getContext('2d', { willReadFrequently: true }); x.scale(c.width / box.w, c.height / box.h); x.translate(-box.x, -box.y); draw(x);
  const d = x.getImageData(0, 0, c.width, c.height).data, a = new Uint8Array(d.length / 4); for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3]; return { a, w: c.width, h: c.height };
}
