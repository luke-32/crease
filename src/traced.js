// Mask rebuilt from straight-on side + front views (same scale) and a top view.
// All tables are in reference pixels: side view = [px, py] with the face to the left, front view = [half width, py].
// MM sets the real size. It is an assumption (shell about 300 mm tall) until a real mask is measured.
import { cubeSphere, clip } from './masks.js';
const MM = .97, X0 = 790, Y0 = 848;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const g = (d, w) => Math.exp(-(d * d) / (w * w));
export const toMM = (x, py, px) => [x * MM, (Y0 - py) * MM, (X0 - px) * MM], fromMM = p => [p[0] / MM, Y0 - p[1] / MM, X0 - p[2] / MM];

export function curve(rows) { // monotone cubic through [t, value] rows: smooth, never overshoots
  const n = rows.length, h = [], s = [], m = [];
  for (let i = 0; i < n - 1; i++) { h[i] = rows[i + 1][0] - rows[i][0]; s[i] = (rows[i + 1][1] - rows[i][1]) / h[i]; }
  m[0] = s[0]; m[n - 1] = s[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = s[i - 1] * s[i] <= 0 ? 0 : 3 * (h[i - 1] + h[i]) / ((2 * h[i] + h[i - 1]) / s[i - 1] + (h[i] + 2 * h[i - 1]) / s[i]);
  const exact = t => {
    if (t <= rows[0][0]) return rows[0][1]; if (t >= rows[n - 1][0]) return rows[n - 1][1];
    let i = 0; while (t > rows[i + 1][0]) i++; const u = (t - rows[i][0]) / h[i], v = 1 - u;
    return rows[i][1] * (1 + 2 * u) * v * v + m[i] * h[i] * u * v * v + rows[i + 1][1] * u * u * (3 - 2 * u) - m[i + 1] * h[i] * u * u * v;
  };
  const a = rows[0][0], N = Math.ceil((rows[n - 1][0] - a) * 8), T = Float64Array.from({ length: N + 2 }, (_, i) => exact(a + i / 8)); // table: called millions of times
  return t => { const u = clamp((t - a) * 8, 0, N), i = u | 0; return T[i] + (T[i + 1] - T[i]) * (u - i); };
}
// centre line of the face, side view: py -> px
const FACE = curve([[697, 790], [698, 780], [700, 765], [705, 750], [710, 739], [720, 724], [730, 712], [740, 703], [750, 696], [760, 692], [770, 689], [780, 687], [790, 685], [800, 683], [812, 683], [870, 685], [905, 689], [920, 690.5], [932, 690], [945, 691.5], [962, 693], [980, 693], [992, 692], [1000, 691], [1008, 690]]);
// half width, front view, without the ear step
const WIDTH = curve([[696.5, 0], [698, 15], [700, 22], [705, 32], [710, 40], [720, 52], [730, 62], [740, 70], [750, 76], [760, 81], [770, 85], [780, 88], [800, 91], [820, 92], [840, 92], [860, 91.5], [880, 89], [895, 86], [908, 80], [920, 69], [935, 59], [951, 49.5], [968, 41], [983, 33], [993, 26], [1003, 17], [1012, 13]]);
// how far back each level reaches its full width
const DEEP = curve([[900, 844], [912, 832], [920, 820], [935, 800], [951, 780], [968, 760], [983, 740], [993, 720], [1003, 702], [1010, 698]]);
const EAR = curve([[781, 0], [785, 8], [790, 9.5], [800, 9], [820, 7.5], [840, 5.5], [860, 3.5], [880, 2], [905, 0]]);
const ROUND = curve([[700, 1.65], [718, 1.55], [745, 1.8], [768, 2.05], [815, 1.8], [870, 1.75], [915, 2], [960, 2.3]]);
// shell outline in the side view (the front is left open: the surface itself ends there)
const SIDE = [[560, 600], [864, 600], [865, 701], [866, 730], [868, 765], [869, 781], [874, 785], [882, 791], [887, 799], [887.5, 815], [886, 842], [884, 868], [880, 890], [877, 902], [872, 909], [862, 912.5], [848, 914], [834, 917], [820, 922], [800, 936], [780, 952], [760, 968], [750, 976], [738, 984], [720, 993], [700, 1002.5], [690, 1006.5], [560, 1012]];
// face opening: near the middle from the front view [half width, py], at the sides from the side view [px, py]
const OPEN_FRONT = [[0, 808], [20, 808.5], [40, 810]], OPEN_SIDE = [[735, 815], [748, 820], [757, 828], [760.5, 838], [760, 850], [756, 864], [749, 876], [738, 886], [725, 893]], OPEN_LOW = [[34, 901], [20, 908.5], [0, 912]];
const HOLES = [[763, 723, 7], [828, 719, 7.6], [782, 763, 8], [829, 833, 8], [821, 872, 8], [750, 940, 8]], SLOT = [[826, 741], [826, 768], 3.6];

const drop = (px, py) => 3.5 * smooth(800, 870, px) * smooth(730, 702, py); // the crown falls slightly towards the back
function half(px, py) { // half width of the shell at a side-view position; -1 outside
  py -= drop(px, py); if (py < 696.5) return -1;
  const f = FACE(py), d = DEEP(py), w = WIDTH(py) + EAR(py) * smooth(745, 845, px); if (px >= d) return w; if (px <= f) return -1;
  const p = ROUND(py); return w * Math.pow(1 - Math.pow((d - px) / (d - f), p), 1 / p);
}
const seg = (x, y, [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1); return Math.hypot(x - ax - t * dx, y - ay - t * dy); };
function relief(x, py, px) { // creases and hollows, in px along the surface normal
  const ax = Math.abs(x); let o = 0;
  o += 1.8 * g(ax, 11) * smooth(800, 770, py) * smooth(702, 725, py);                                                   // centre ridge
  o += 4.5 * g(seg(px, py, [706, 742], [800, 722]), 8) * smooth(20, 40, ax);                    // brow ridge up to the crown
  o -= 7 * g((px - 752) / 34, 1) * g((py - 758) / 13, 1) * smooth(35, 60, ax);                // hollow behind the brow
  o += 3 * g(py - 779, 4) * smooth(700, 740, px);                                           // ledge above the cheek
  o -= 4.5 * g(seg(px, py, [768, 893], [738, 948]), 9) * smooth(20, 40, ax);                    // hollow beside the chin
  { const s = ((px - 790) * 47 + (py - 915) * 82) / 94.5; o += 3 * smooth(-7, 5, s) * smooth(26, 8, s) * smooth(780, 815, px); }                                         // jaw crease
  o += 3 * g(seg(px, py, [722, 905], [718, 975]), 5);                                         // chin corner
  return o;
}
function sdf(poly, x, y) { // > 0 inside
  let d = Infinity, r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    d = Math.min(d, seg(x, y, poly[j], poly[i])); const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) r = !r;
  }
  return r ? d : -d;
}
const round = pts => { // closed Catmull-Rom, so traced points do not show as corners
  const n = pts.length, out = [];
  pts.forEach((b, i) => { const a = pts[(i + n - 1) % n], c = pts[(i + 1) % n], d = pts[(i + 2) % n]; for (let k = 0; k < 3; k++) { const t = k / 3; out.push([0, 1].map(q => .5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t))); } });
  return out;
};
const turn = (x, px) => Math.atan2(x, 850 - px) * 110; // unrolls the front so both views can be mixed
const pxAt = (x, py) => { let a = FACE(py), b = 844; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; half(m, py) < x ? a = m : b = m; } return b; };

export function buildTraced() {
  // shell: shoot rays from inside until they leave the traced volume
  const cs = cubeSphere(116), C = [0, 850, 800], out = { pos: [], idx: [] };
  const inside = (x, py, px) => px < 925 && py < 1040 && Math.abs(x) < half(px, py);
  const shoot = d => { // d: x, up, front
    const at = r => [C[0] + d[0] * r, C[1] - d[1] * r, C[2] - d[2] * r]; let a = 0, b = 4;
    while (b < 330 && inside(...at(b))) { a = b; b += 5; } for (let i = 0; i < 16; i++) { const m = (a + b) / 2; inside(...at(m)) ? a = m : b = m; }
    const p = at(a), o = relief(...p); return p.map((v, k) => v + o * [d[0], -d[1], -d[2]][k]);
  };
  const raw = cs.pos.map(shoot);
  for (let pass = 0; pass < 2; pass++) { // split long edges, mainly on the jaw where rays graze the surface
    const mid = new Map(), tris = [];
    const M = (i, j) => { const k = Math.min(i, j) * 1e6 + Math.max(i, j); if (!mid.has(k)) { let v = -1; if (Math.hypot(...raw[i].map((c, a) => c - raw[j][a])) > 4.6) { const d = cs.pos[i].map((c, a) => c + cs.pos[j][a]), l = Math.hypot(...d); v = raw.length; cs.pos.push(d.map(c => c / l)); raw.push(shoot(cs.pos[v])); } mid.set(k, v); } return mid.get(k); };
    for (const [a, b, c] of cs.idx) {
      const m = [M(a, b), M(b, c), M(c, a)], n = m.filter(v => v >= 0).length;
      if (!n) tris.push([a, b, c]); else if (n === 3) tris.push([a, m[0], m[2]], [m[0], b, m[1]], [m[2], m[1], c], m);
      else { const r = n === 1 ? m.findIndex(v => v >= 0) : (m.findIndex(v => v < 0) + 1) % 3, q = [a, b, c], A = q[r], B = q[(r + 1) % 3], C2 = q[(r + 2) % 3], p = m[r], s = m[(r + 1) % 3];
        if (n === 1) tris.push([A, p, C2], [p, B, C2]); else tris.push([p, B, s], [A, p, s], [A, s, C2]); }
    }
    cs.idx = tris;
  }
  const right = [...OPEN_FRONT.map(([x, y]) => [turn(x, pxAt(x, y)), y]), ...OPEN_SIDE.map(([px, y]) => [turn(half(px, y), px), y]), ...OPEN_LOW.map(([x, y]) => [turn(x, pxAt(x, y)), y])];
  const open = round([...right, ...right.slice(1, -1).reverse().map(([a, y]) => [-a, y])]);
  // vents are drilled along the surface normal
  const drill = (x, py, px) => { const e = 1.5, n = [1, -(half(px, py + e) - half(px, py - e)) / (2 * e), -(half(px + e, py) - half(px - e, py)) / (2 * e)], l = Math.hypot(...n); return { c: [x, py, px], n: n.map(v => v / l) }; };
  const holes = [...HOLES.map(([px, py, r]) => [drill(half(px, py), py, px), null, r]),
    [drill(half(...SLOT[0]), SLOT[0][1], SLOT[0][0]), [half(...SLOT[1]), SLOT[1][1], SLOT[1][0]], SLOT[2]]];
  const holeDist = (p, [h, end, r]) => {
    let v = p.map((q, i) => q - h.c[i]); const t = v[0] * h.n[0] + v[1] * h.n[1] + v[2] * h.n[2]; if (Math.abs(t) > 25) return 99; v = v.map((q, i) => q - h.n[i] * t);
    if (end) { let e = end.map((q, i) => q - h.c[i]); const k = e[0] * h.n[0] + e[1] * h.n[1] + e[2] * h.n[2]; e = e.map((q, i) => q - h.n[i] * k); const s = clamp((v[0] * e[0] + v[1] * e[1] + v[2] * e[2]) / (e[0] ** 2 + e[1] ** 2 + e[2] ** 2), 0, 1); v = v.map((q, i) => q - e[i] * s); }
    return Math.hypot(...v) - r;
  };
  const shell = ([x, py, px]) => {
    if (px > 900) return -9; let f = sdf(SIDE, px, py); if (px < 785 && py > 790 && py < 930) f = Math.min(f, -sdf(open, turn(x, px), py));
    const q = [Math.abs(x), py, px]; for (const h of holes) f = Math.min(f, holeDist(q, h)); return f;
  };
  clip(raw, cs.idx, shell, out); const parts = { v: out.pos.length, t: out.idx.length }; // everything after this is the back plate
  // back plate: outline from the rear view, depth estimated (no side view of it exists)
  const cb = cubeSphere(60), plate = cb.pos.map(d => { const r = Math.pow(Math.abs(d[0] / 82) ** 2.4 + Math.abs(d[1] / 92) ** 2.4 + Math.abs(d[2] / 64) ** 2.4, -1 / 2.4); return [d[0] * r, 797 - d[1] * r, 862 - d[2] * r]; });
  clip(plate, cb.idx, ([x, py, px]) => { const v = Math.max(0, (py - 794) / 82); return Math.min(px - 872, (1 - Math.pow((x / 92) ** 4 + v ** 4, .25)) * 82); }, out);
  return { pos: out.pos.map(p => toMM(...p)), idx: out.idx, shell: parts };
}

export function tracedCage() { // bars traced in the front view, with depth from the side view
  const P = [], I = [];
  const bar = (ctrl, r = 2.1) => {
    const n = ctrl.length, q = []; for (let i = 0; i < n - 1; i++) { const a = ctrl[Math.max(0, i - 1)], b = ctrl[i], c = ctrl[i + 1], d = ctrl[Math.min(n - 1, i + 2)]; for (let k = 0; k < 12; k++) { const t = k / 12; q.push([0, 1, 2].map(j => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t))); } } q.push(ctrl[n - 1]);
    const pts = q.map(p => toMM(...p)), S = 10, base = P.length / 3;
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], unit = v => { const l = Math.hypot(...v) || 1; return v.map(w => w / l); }, x3 = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const t = unit(b.map((v, k) => v - a[k])), u = unit(x3(t, Math.abs(t[2]) > .9 ? [0, 1, 0] : [0, 0, 1])), w = x3(t, u);
      for (let s = 0; s < S; s++) { const c = Math.cos(s / S * 6.28319) * r, e = Math.sin(s / S * 6.28319) * r; P.push(...p.map((v, k) => v + u[k] * c + w[k] * e)); }
    });
    for (let i = 0; i + 1 < pts.length; i++) for (let s = 0; s < S; s++) { const a = base + i * S + s, b = base + i * S + (s + 1) % S; I.push(a, b, a + S, b, b + S, a + S); }
  };
  const both = pts => bar([...pts.slice(1).reverse().map(([x, y, z]) => [-x, y, z]), ...pts]), pair = pts => { bar(pts); bar(pts.map(([x, y, z]) => [-x, y, z])); };
  // [x from the front view, py, px from the side view]
  both([[0, 784, 674], [25, 784.5, 678], [53, 786, 700], [78, 788, 745], [92, 790, 793]]);
  pair([[92, 790, 793], [88, 838, 782], [84, 885, 772]]);
  both([[0, 918, 686], [25, 914, 691], [52, 902, 718], [84, 885, 772]]);
  both([[0, 809, 677], [30, 810, 679], [54, 817, 688], [70, 829, 703], [78, 846, 725], [84, 884, 771]]);
  both([[0, 873, 672], [30, 867, 675], [55, 850, 688], [72, 825, 707], [86, 789, 735]]);
  both([[0, 911, 690], [25, 906, 691], [52, 888, 703], [73, 858, 728], [84, 830, 747], [91, 790, 775]]);
  both([[0, 878, 678], [20, 883, 684], [38, 892, 697], [50, 906, 720]]);
  both([[0, 801, 679], [38, 801, 686], [46, 797, 690], [53, 786, 700]]);
  pair([[4, 919, 690], [4, 870, 674], [4, 808, 675], [13, 784, 675]]);
  return { pos: P, idx: I };
}
