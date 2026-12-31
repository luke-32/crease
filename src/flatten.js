// Surface patch -> flat sheet, as close to "no stretching" as possible (ARAP parameterisation).
// Works on any triangle mesh, so a scanned mask needs no changes here.
// Flat coordinates are mm, x right, y DOWN, origin at the sticker's anchor, seen from outside.

export function adjacency(mesh) {
  if (mesh.adj) return mesh.adj;
  const n = mesh.pos.length / 3, idx = mesh.idx, start = new Uint32Array(n + 1);
  for (const i of idx) start[i + 1]++;
  for (let i = 0; i < n; i++) start[i + 1] += start[i];
  const fill = start.slice(), list = new Uint32Array(idx.length);
  for (let k = 0; k < idx.length; k++) list[fill[idx[k]]++] = (k / 3) | 0;
  return (mesh.adj = { start, list });
}

export function raycast(mesh, o, d) {
  const { pos, idx } = mesh; let best = null;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const e1x = pos[b] - pos[a], e1y = pos[b + 1] - pos[a + 1], e1z = pos[b + 2] - pos[a + 2];
    const e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
    const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (det < 1e-9) continue; // front faces only
    const tx = o[0] - pos[a], ty = o[1] - pos[a + 1], tz = o[2] - pos[a + 2];
    const u = (tx * px + ty * py + tz * pz) / det; if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det; if (v < 0 || u + v > 1) continue;
    const s = (e2x * qx + e2y * qy + e2z * qz) / det;
    if (s > 0 && (!best || s < best.dist)) best = { dist: s, face: t / 3, bary: [1 - u - v, u, v], p: [o[0] + d[0] * s, o[1] + d[1] * s, o[2] + d[2] * s] };
  }
  return best;
}

export const inside = (poly, x, y) => {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) r = !r;
  }
  return r;
};
const polyDist = (poly, x, y) => {
  let m = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], dx = poly[i][0] - ax, dy = poly[i][1] - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    m = Math.min(m, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return m;
};

function geodesic(mesh, hit, radius) { // Dijkstra over mesh edges
  const { pos, idx } = mesh, { start, list } = adjacency(mesh), dist = new Map(), heap = [];
  const push = (d, v) => { let i = heap.push([d, v]) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => {
    const r = heap[0], l = heap.pop();
    if (heap.length) { heap[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } }
    return r;
  };
  for (let k = 0; k < 3; k++) { const v = idx[hit.face * 3 + k]; push(Math.hypot(...[0, 1, 2].map(a => pos[v * 3 + a] - hit.p[a])), v); }
  while (heap.length) {
    const [d, v] = pop(); if (dist.has(v)) continue; dist.set(v, d);
    for (let s = start[v]; s < start[v + 1]; s++) for (let k = 0; k < 3; k++) {
      const w = idx[list[s] * 3 + k]; if (dist.has(w)) continue;
      const nd = d + Math.hypot(pos[w * 3] - pos[v * 3], pos[w * 3 + 1] - pos[v * 3 + 1], pos[w * 3 + 2] - pos[v * 3 + 2]);
      if (nd < radius) push(nd, w);
    }
  }
  return dist;
}

function patchFrom(mesh, faces, seedFace) { // keep the piece connected to the anchor, renumber
  const { idx } = mesh, set = new Set(faces), { start, list } = adjacency(mesh), ok = new Set([seedFace]), q = [seedFace];
  while (q.length) {
    const f = q.pop();
    for (let e = 0; e < 3; e++) { // cross shared edges only
      const a = idx[f * 3 + e], b = idx[f * 3 + (e + 1) % 3];
      for (let s = start[a]; s < start[a + 1]; s++) {
        const g = list[s]; if (ok.has(g) || !set.has(g)) continue;
        if (idx[g * 3] === b || idx[g * 3 + 1] === b || idx[g * 3 + 2] === b) { ok.add(g); q.push(g); }
      }
    }
  }
  const map = new Map(), verts = [], tri = [];
  for (const f of ok) for (let k = 0; k < 3; k++) { const v = idx[f * 3 + k]; if (!map.has(v)) { map.set(v, verts.length); verts.push(v); } tri.push(map.get(v)); }
  return { verts, tri, faces: [...ok], map };
}

// Exact solver for the flattening equations: band ordering (reverse Cuthill-McKee) + Cholesky.
// The matrix never changes during the iterations, so it is factored once and reused.
function factor(n, E, I, J, W, diag) {
  const deg = new Uint32Array(n + 1); for (let k = 0; k < E; k++) { deg[I[k] + 1]++; deg[J[k] + 1]++; } for (let i = 0; i < n; i++) deg[i + 1] += deg[i];
  const at = deg.slice(), nb = new Uint32Array(2 * E); for (let k = 0; k < E; k++) { nb[at[I[k]]++] = J[k]; nb[at[J[k]]++] = I[k]; }
  const bfs = s => { const seen = new Uint8Array(n), o = [s]; seen[s] = 1; for (let h = 0; h < o.length; h++) { const v = o[h], c = []; for (let q = deg[v]; q < deg[v + 1]; q++) if (!seen[nb[q]]) { seen[nb[q]] = 1; c.push(nb[q]); } c.sort((a, b) => deg[a + 1] - deg[a] - deg[b + 1] + deg[b]); for (const w of c) o.push(w); } return o; };
  let ord = bfs(0); ord = bfs(ord[n - 1]); ord = bfs(ord[n - 1]).reverse();
  const pos = new Uint32Array(n); ord.forEach((v, i) => pos[v] = i);
  const first = Uint32Array.from({ length: n }, (_, i) => i); for (let k = 0; k < E; k++) { const a = pos[I[k]], b = pos[J[k]], hi = Math.max(a, b), lo = Math.min(a, b); if (lo < first[hi]) first[hi] = lo; }
  const row = new Float64Array(n); let size = 0; for (let i = 0; i < n; i++) { row[i] = size - first[i]; size += i - first[i] + 1; } // entry (i, j) lives at row[i] + j
  const L = new Float64Array(size); for (let i = 0; i < n; i++) L[row[i] + i] = diag[ord[i]] * (ord[i] === 0 ? 2 : 1);
  for (let k = 0; k < E; k++) { const a = pos[I[k]], b = pos[J[k]]; L[row[Math.max(a, b)] + Math.min(a, b)] -= W[k]; }
  for (let i = 0; i < n; i++) { const ri = row[i], fi = first[i];
    for (let j = fi; j <= i; j++) { const rj = row[j]; let v = L[ri + j]; for (let k = Math.max(fi, first[j]); k < j; k++) v -= L[ri + k] * L[rj + k]; L[ri + j] = j < i ? v / L[rj + j] : Math.sqrt(Math.max(v, 1e-12)); } }
  const y = new Float64Array(n);
  return (x, b) => {
    for (let i = 0; i < n; i++) { const ri = row[i]; let v = b[ord[i]]; for (let k = first[i]; k < i; k++) v -= L[ri + k] * y[k]; y[i] = v / L[ri + i]; }
    for (let i = n - 1; i >= 0; i--) { const ri = row[i], v = (y[i] /= L[ri + i]); for (let k = first[i]; k < i; k++) y[k] -= L[ri + k] * v; }
    let m = 0; for (let i = 0; i < n; i++) { m = Math.max(m, Math.abs(x[ord[i]] - y[i])); x[ord[i]] = y[i]; } return m; // largest move, mm
  };
}

function arap(mesh, patch, uv, iters) {
  const { pos } = mesh, { verts, tri } = patch, n = verts.length, T = tri.length / 3;
  const X = new Float64Array(T * 4), W = new Float64Array(T * 3); // isometric 2D copy of each triangle, cot weights
  for (let t = 0; t < T; t++) {
    const [a, b, c] = [0, 1, 2].map(k => verts[tri[t * 3 + k]] * 3);
    const e1 = [0, 1, 2].map(k => pos[b + k] - pos[a + k]), e2 = [0, 1, 2].map(k => pos[c + k] - pos[a + k]);
    const l = Math.hypot(...e1) || 1e-6, dx = (e1[0] * e2[0] + e1[1] * e2[1] + e1[2] * e2[2]) / l;
    const h = Math.sqrt(Math.max(1e-10, e2[0] ** 2 + e2[1] ** 2 + e2[2] ** 2 - dx * dx));
    X.set([l, 0, dx, h], t * 4);
    const cot = (ux, uy, vx, vy) => Math.max(.02, Math.min(20, (ux * vx + uy * vy) / Math.max(1e-9, Math.abs(ux * vy - uy * vx))));
    W[t * 3] = cot(-dx, -h, l - dx, -h);     // edge 0-1, angle at 2
    W[t * 3 + 1] = cot(l, 0, dx, h);         // edge 1-2, angle at 0
    W[t * 3 + 2] = cot(-l, 0, dx - l, h);    // edge 2-0, angle at 1
  }
  const xk = (t, k) => k === 0 ? [0, 0] : k === 1 ? [X[t * 4], 0] : [X[t * 4 + 2], X[t * 4 + 3]];
  const diag = new Float64Array(n), E = T * 3, I = new Uint32Array(E), J = new Uint32Array(E), DX = new Float64Array(E), DY = new Float64Array(E);
  for (let t = 0; t < T; t++) for (let e = 0; e < 3; e++) {
    const k = t * 3 + e, p = xk(t, e), q = xk(t, (e + 1) % 3);
    I[k] = tri[k]; J[k] = tri[t * 3 + (e + 1) % 3]; DX[k] = p[0] - q[0]; DY[k] = p[1] - q[1];
    diag[I[k]] += W[k]; diag[J[k]] += W[k];
  }
  const solve = factor(n, E, I, J, W, diag); // vertex 0 is softly pinned
  const [U, V] = uv, bx = new Float64Array(n), by = new Float64Array(n);
  for (let it = 0; it < iters; it++) {
    bx.fill(0); by.fill(0);
    for (let t = 0; t < T; t++) {
      let a = 0, b = 0;
      for (let k = t * 3; k < t * 3 + 3; k++) {
        const ux = U[I[k]] - U[J[k]], uy = V[I[k]] - V[J[k]];
        a += W[k] * (ux * DX[k] + uy * DY[k]); b += W[k] * (uy * DX[k] - ux * DY[k]);
      }
      const l = Math.hypot(a, b) || 1; a /= l; b /= l;
      for (let k = t * 3; k < t * 3 + 3; k++) {
        const gx = W[k] * (a * DX[k] - b * DY[k]), gy = W[k] * (b * DX[k] + a * DY[k]);
        bx[I[k]] += gx; bx[J[k]] -= gx; by[I[k]] += gy; by[J[k]] -= gy;
      }
    }
    bx[0] += U[0] * diag[0]; by[0] += V[0] * diag[0];
    if (Math.max(solve(U, bx), solve(V, by)) < .01) break;
  }
  return X;
}

// Where the outline runs past the mask, the cut line follows the mask's own edge instead.
// Returns closed loops in flat mm, and whether any mask edge is part of them.
export function cutLoops(patch, uv, outline) {
  const n = uv.length / 2, f = new Float64Array(n), P = [], id = new Map(), next = new Map(), count = new Map();
  for (let i = 0; i < n; i++) { const x = uv[i * 2], y = uv[i * 2 + 1], d = polyDist(outline, x, y); f[i] = d < .02 ? .02 : inside(outline, x, y) ? d : -d; }
  const put = (k, x, y, on, ...src) => { if (!id.has(k)) { id.set(k, P.length); P.push([x, y, on, ...src]); } return id.get(k); };
  const V = i => put(i, uv[i * 2], uv[i * 2 + 1], false, i, i, 0);
  const E = (i, j) => { if (i > j) [i, j] = [j, i]; const t = f[i] / (f[i] - f[j]); return put(`${i}_${j}`, uv[i * 2] + t * (uv[j * 2] - uv[i * 2]), uv[i * 2 + 1] + t * (uv[j * 2 + 1] - uv[i * 2 + 1]), true, i, j, t); };
  for (let t = 0; t < patch.tri.length; t += 3) {
    const q = []; for (let e = 0; e < 3; e++) { const i = patch.tri[t + e], j = patch.tri[t + (e + 1) % 3]; if (f[i] > 0) q.push(V(i)); if (f[i] * f[j] < 0) q.push(E(i, j)); }
    for (let k = 0; k < q.length; k++) { const a = q[k], b = q[(k + 1) % q.length], back = b * 1e6 + a; count.has(back) ? count.delete(back) : count.set(a * 1e6 + b, [a, b]); }
  }
  for (const [a, b] of count.values()) next.has(a) ? next.get(a).push(b) : next.set(a, [b]);
  const loops = [], src = []; let edge = false; // src: where each loop point sits on the mesh [vertex, vertex, mix]
  for (const a of next.keys()) while (next.get(a).length) {
    const l = []; let v = a; do { l.push(P[v]); v = next.get(v)?.pop(); } while (v !== undefined && v !== a);
    let A = 0; l.forEach((p, i) => { const q = l[(i + 1) % l.length]; A += p[0] * q[1] - q[0] * p[1]; });
    if (Math.abs(A) < 8) continue; if (l.some(p => !p[2])) edge = true; loops.push(l.map(p => [p[0], p[1]])); src.push(l.map(p => p.slice(3)));
  }
  return { loops, edge, src };
}

export function flatten(mesh, hit, outline, upHint = [0, 1, 0], quick = false) { // quick: rough but fast, for dragging
  const { pos, idx } = mesh, f3 = hit.face * 3;
  const P = v => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], sub = (a, b) => a.map((v, i) => v - b[i]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
  const A = P(idx[f3]), B = P(idx[f3 + 1]), C = P(idx[f3 + 2]), nor = mesh.nor || null;
  let N = unit(cross(sub(B, A), sub(C, A)));
  if (nor) { // average normal nearby, not just the triangle that was hit
    const near = geodesic(mesh, hit, 15); let q = N; for (const v of near.keys()) q = q.map((c, k) => c + nor[v * 3 + k]); N = unit(q);
  }
  if (Math.abs(dot(N, upHint)) > .95) upHint = [0, 0, -1];
  const up = unit(upHint.map((v, i) => v - N[i] * dot(N, upHint))), right = cross(up, N);
  const { start, list } = adjacency(mesh);

  const reach = Math.max(...outline.map(p => Math.hypot(p[0], p[1]))) * (quick ? 1.03 : 1.18) + (quick ? 5 : 14);
  const dist = geodesic(mesh, hit, reach), fs = new Set();
  for (const v of dist.keys()) for (let s = start[v]; s < start[v + 1]; s++) { const f = list[s]; if (dist.has(idx[f * 3]) && dist.has(idx[f * 3 + 1]) && dist.has(idx[f * 3 + 2])) fs.add(f); }
  fs.add(hit.face);
  let patch = patchFrom(mesh, fs, hit.face);
  let U = new Float64Array(patch.verts.length), V = U.slice();
  patch.verts.forEach((v, i) => { const q = sub(P(v), hit.p), x = dot(q, right), y = dot(q, up), l = Math.hypot(x, y) || 1, g = dist.get(v) ?? l; U[i] = x / l * g * .95; V[i] = y / l * g * .95; });

  const align = () => { // anchor to origin, "up" on the mask to up on paper
    const [a, b, c] = [0, 1, 2].map(k => patch.map.get(idx[f3 + k])), w = hit.bary;
    const ox = U[a] * w[0] + U[b] * w[1] + U[c] * w[2], oy = V[a] * w[0] + V[b] * w[1] + V[c] * w[2];
    // best rotation over the area around the anchor, so one odd triangle cannot twist the panel
    let gx = 0, gy = 0;
    patch.verts.forEach((v, i) => { if ((dist.get(v) ?? 99) > 25) return; const q = sub(P(v), hit.p), x = dot(q, right), y = dot(q, up), u = U[i] - ox, w = V[i] - oy; gy += u * x + w * y; gx += u * y - w * x; });
    const l = Math.hypot(gx, gy) || 1; gx /= l; gy /= l;
    for (let i = 0; i < U.length; i++) { const x = U[i] - ox, y = V[i] - oy; U[i] = x * gy - y * gx; V[i] = x * gx + y * gy; }
  };
  arap(mesh, patch, [U, V], quick ? 3 : 6); align();
  if (quick) { const uv = new Float32Array(U.length * 2); for (let i = 0; i < U.length; i++) { uv[i * 2] = U[i]; uv[i * 2 + 1] = -V[i]; } return { verts: patch.verts, tri: new Uint32Array(patch.tri), uv }; }

  // second pass: only the part under the sticker matters, so let the rest go
  const near = patch.verts.map((_, i) => inside(outline, U[i], -V[i]) || polyDist(outline, U[i], -V[i]) < 16);
  const keep = patch.faces.filter((f, t) => near[patch.tri[t * 3]] || near[patch.tri[t * 3 + 1]] || near[patch.tri[t * 3 + 2]]); keep.push(hit.face);
  const p2 = patchFrom(mesh, keep, hit.face), U2 = new Float64Array(p2.verts.length), V2 = U2.slice();
  p2.verts.forEach((v, i) => { const o = patch.map.get(v); U2[i] = U[o]; V2[i] = V[o]; });
  patch = p2; U = U2; V = V2;
  const X = arap(mesh, patch, [U, V], 80); align();

  // how much must vinyl stretch (+) or shrink (-) to go from flat to mask
  const T = patch.tri.length / 3, heat = new Float32Array(U.length), cnt = new Uint16Array(U.length), rows = []; let flips = 0;
  for (let t = 0; t < T; t++) {
    const [a, b, c] = [0, 1, 2].map(k => patch.tri[t * 3 + k]), l = X[t * 4], dx = X[t * 4 + 2], h = X[t * 4 + 3];
    const j11 = (U[b] - U[a]) / l, j21 = (V[b] - V[a]) / l, j12 = (U[c] - U[a] - j11 * dx) / h, j22 = (V[c] - V[a] - j21 * dx) / h;
    const p = Math.hypot(j11 + j22, j21 - j12) / 2, q = Math.hypot(j11 - j22, j21 + j12) / 2, det = j11 * j22 - j12 * j21;
    const s = Math.max(Math.abs(1 / (p + q) - 1), Math.abs(1 / Math.max(.2, Math.abs(p - q)) - 1));
    for (const v of [a, b, c]) { heat[v] += Math.min(s, 1); cnt[v]++; }
    if (inside(outline, (U[a] + U[b] + U[c]) / 3, -(V[a] + V[b] + V[c]) / 3)) { rows.push([s, l * h / 2]); if (det <= 0) flips++; }
  }
  for (let i = 0; i < heat.length; i++) heat[i] /= cnt[i] || 1;
  rows.sort((a, b) => a[0] - b[0]);
  const area = rows.reduce((s, r) => s + r[1], 0); let acc = 0, p98 = 0, mean = 0;
  for (const [s, w] of rows) { mean += s * w; acc += w; if (acc <= area * .98) p98 = s; }
  const uv = new Float32Array(U.length * 2); for (let i = 0; i < U.length; i++) { uv[i * 2] = U[i]; uv[i * 2 + 1] = -V[i]; }
  const { loops, edge, src } = cutLoops(patch, uv, outline);
  return { verts: patch.verts, tri: new Uint32Array(patch.tri), uv, heat, loops, edge, src, stretch: p98, mean: mean / (area || 1), area, flips };
}
