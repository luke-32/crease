import { buildTraced, tracedCage } from './traced.js';
// Mesh helpers shared by the mask builders. Units: mm. +z = front, +y = up, +x = wearer's left.
// A scanned mask can replace the traced one by returning the same {pos, idx} structure.

export function cubeSphere(N) {
  const pos = [], idx = [], seen = new Map();
  const add = d => {
    const k = d.map(v => Math.round(v * 1e5)).join();
    if (!seen.has(k)) { seen.set(k, pos.length); const l = Math.hypot(...d); pos.push(d.map(v => v / l)); }
    return seen.get(k);
  };
  for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) {
    const g = [];
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const d = [0, 0, 0]; d[ax] = s;
      d[(ax + 1) % 3] = Math.tan((i / N - .5) * Math.PI / 2); d[(ax + 2) % 3] = Math.tan((j / N - .5) * Math.PI / 2);
      g.push(add(d));
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const a = g[i * (N + 1) + j], b = g[(i + 1) * (N + 1) + j], c = g[(i + 1) * (N + 1) + j + 1], e = g[i * (N + 1) + j + 1];
      if (s > 0) idx.push([a, b, c], [a, c, e]); else idx.push([a, c, b], [a, e, c]);
    }
  }
  return { pos, idx };
}

// Cut a mesh along field = 0, keeping the positive side, with clean edges.
export function clip(pos, tris, field, out) {
  const f = pos.map(p => { const v = field(p); return Math.abs(v) < .2 ? 0 : v; });
  const vmap = new Map(), emap = new Map();
  const V = i => { if (!vmap.has(i)) { vmap.set(i, out.pos.length); out.pos.push(pos[i]); } return vmap.get(i); };
  const E = (i, j) => {
    if (i > j) [i, j] = [j, i];
    const k = i * 1e6 + j;
    if (!emap.has(k)) {
      const t = f[i] / (f[i] - f[j]);
      emap.set(k, out.pos.length); out.pos.push(pos[i].map((v, a) => v + t * (pos[j][a] - v)));
    }
    return emap.get(k);
  };
  for (const t of tris) {
    if (!t.some(i => f[i] > 0)) continue;
    const poly = [];
    for (let e = 0; e < 3; e++) {
      const i = t[e], j = t[(e + 1) % 3];
      if (f[i] >= 0) poly.push(V(i));
      if (f[i] * f[j] < 0) poly.push(E(i, j));
    }
    for (let k = 1; k + 1 < poly.length; k++) out.idx.push([poly[0], poly[k], poly[k + 1]]);
  }
}

export function normals(pos, idx) {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const i of [a, b, c]) { n[i] += x; n[i + 1] += y; n[i + 2] += z; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}

// Mesh edges used by one triangle only = the physical rim of the mask.
export function boundaryEdges(idx) {
  const m = new Map();
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
    const i = idx[t + e], j = idx[t + (e + 1) % 3], k = Math.min(i, j) * 1e6 + Math.max(i, j);
    m.has(k) ? m.set(k, null) : m.set(k, [i, j]);
  }
  return [...m.values()].filter(Boolean);
}

function rim(pos, nor, edges, depth) {
  const P = [], I = [];
  for (const [i, j] of edges) {
    const b = P.length / 3;
    for (const [v, d] of [[i, 0], [j, 0], [j, depth], [i, depth]]) for (let a = 0; a < 3; a++) P.push(pos[v * 3 + a] - nor[v * 3 + a] * d);
    I.push(b, b + 2, b + 1, b, b + 3, b + 2, b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return { pos: P, idx: I };
}

// Closed loops of boundary vertices, longest first.
export function edgeRings(idx) {
  const next = new Map(boundaryEdges(idx)), rings = [];
  while (next.size) { const l = []; let v = next.keys().next().value; while (next.has(v)) { l.push(v); const w = next.get(v); next.delete(v); v = w; } rings.push(l); }
  return rings.sort((a, b) => b.length - a.length);
}

// Triangles that close a vent, zipped as a strip from one end to the other (a fan would pinch the long slots).
function bridge(pos, l) {
  const out = [], n = l.length, at = i => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), v = i => l[i % n];
  const c = [0, 1, 2].map(k => l.reduce((s, i) => s + pos[i * 3 + k], 0) / n), end = l.reduce((b, w, i) => far(at(w), c) > far(at(l[b]), c) ? i : b, 0); let a = end, b = end + n;
  while (b - a > 2) { if (a === end && b === end + n) { out.push(v(a + 1), v(a), v(b - 1)); a++; b--; } else if (far(at(v(a + 1)), at(v(b))) < far(at(v(b - 1)), at(v(a)))) { out.push(v(a + 1), v(a), v(b)); a++; } else { out.push(v(b), v(b - 1), v(a)); b--; } }
  if (b - a === 2) out.push(v(a + 1), v(a), v(b)); return out;
}

// idx: the surface a sticker covers, vents closed, so stickers are solid. open: the physical shell with its vents, for 3D.
export function buildMask() {
  const out = buildTraced(), pos = new Float32Array(out.pos.flat()), open = new Uint32Array(out.idx.flat()), nor = normals(pos, open);
  const rings = edgeRings(open.subarray(0, out.shell.t * 3)), fill = rings.slice(2).flatMap(l => bridge(pos, l)); // the two longest are the face opening and the rear edge
  const idx = new Uint32Array(open.length + fill.length); idx.set(open); idx.set(fill, open.length);
  const key = (a, b, c) => [a, b, c].sort((x, y) => x - y).join(), closed = new Set(); for (let t = 0; t < fill.length; t += 3) closed.add(key(fill[t], fill[t + 1], fill[t + 2]));
  return { pos, idx, open, fill, nor, rings, shell: out.shell, isVent: (a, b, c) => closed.has(key(a, b, c)), rim: rim(pos, nor, boundaryEdges(open), 4.5), cage: tracedCage() };
}
