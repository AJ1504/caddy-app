// Linear-elastic 3D finite elements on a voxel grid. Pure JS, typed arrays, no DOM: runs in a worker or in node.
//  Grid      a box of equal bricks, turned to line up with the part's main flat faces.
//  Partly filled bricks: each brick is integrated at 8 points and every point is weighted by how full its eighth of the brick is,
//            so a surface that cuts through a brick keeps the right area AND the right place, which is what bending depends on.
//  Bending   Wilson-Taylor incompatible modes (3 per brick, mean removed so they pass the patch test) stop thin parts from locking.
//  Solve     conjugate gradients with a multigrid V-cycle: symmetric block Gauss-Seidel, coarse bricks merged from fine ones,
//            exact (envelope Cholesky) on the coarsest grid. Node stencils are shared between nodes that look alike.
import { layFlat } from '../kernel/print.js'
import { topology } from './stress-faces.js'
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l) }
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const named = (name, m) => Object.assign(Error(m), { name })

// ---------- the part ----------
// The way the layers are stacked, in part coordinates (print.js decides how a part lies on the bed).
export function layerAxis(flip) { const t = layFlat({ v: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1), i: [] }, flip || 'none').v; return [t[5] - t[2], t[8] - t[2], t[11] - t[2]] }

// Turn the grid to the faces that cover the most area. Stays as drawn when that is nearly as good.
function frameOf(T) {
  const dirs = []; for (let t = 0; t < T.nt; t++) { const a = T.A[t]; if (a < 1e-9) continue; const n = [T.N[t * 3], T.N[t * 3 + 1], T.N[t * 3 + 2]]; let d = null; for (const q of dirs) if (Math.abs(dot(q.n, n)) > 0.9997) { d = q; break } if (d) d.a += a; else if (dirs.length < 400) dirs.push({ n, a }) }
  dirs.sort((a, b) => b.a - a.a); const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; if (!dirs.length) return I
  const score = R => { let s = 0; for (const d of dirs) if (R.some(r => Math.abs(dot(r, d.n)) > 0.9997)) s += d.a; return s }
  const z = dirs[0].n, second = dirs.find(d => Math.abs(dot(d.n, z)) < 0.02); let x = second ? second.n : Math.abs(z[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0]; x = unit(x.map((v, i) => v - dot(x, z) * z[i]))
  const R = [x, cross(z, x), z]; return score(I) >= 0.8 * score(R) ? I : R
}
export function prepare(part, turn = true) {
  if (!part?.v?.length || !part?.i?.length) throw named('BadMesh', 'This part has no surface to test.')
  for (let k = 0; k < part.v.length; k++) if (!Number.isFinite(part.v[k])) throw named('BadMesh', 'This part has broken points in its surface, so it cannot be tested.')
  const T = topology(part), R = turn ? frameOf(T) : [[1, 0, 0], [0, 1, 0], [0, 0, 1]], n = T.id.length, X = new Float64Array(n * 3), lo = [1e30, 1e30, 1e30], hi = [-1e30, -1e30, -1e30]
  // points that are the same corner get exactly the same numbers, so no ray can slip between two triangles
  const first = new Map(), own = new Int32Array(n); for (let k = 0; k < n; k++) { const f = first.get(T.id[k]); if (f === undefined) { first.set(T.id[k], k); own[k] = k } else own[k] = f }
  for (let k = 0; k < n; k++) { const s = own[k] * 3; for (let d = 0; d < 3; d++) { const q = R[d][0] * part.v[s] + R[d][1] * part.v[s + 1] + R[d][2] * part.v[s + 2]; X[k * 3 + d] = q; if (q < lo[d]) lo[d] = q; if (q > hi[d]) hi[d] = q } }
  const vol = Math.abs(T.volume), size = hi.map((h, d) => h - lo[d]); if (!(vol > 1e-6 * size[0] * size[1] * size[2]) || Math.min(...size) < 1e-3) throw named('BadMesh', 'This surface does not close around a solid, so there is nothing to test.')
  return { part, T, R, X, lo, hi, size, volume: vol, area: T.area, out: T.volume >= 0 ? 1 : -1, own }
}

// ---------- fill ----------
const SUB = 4 // rays per brick and direction
// Bricks and how full each eighth is, measured with exact ray stretches along all three axes.
export function voxelise(P, h) {
  const { X, part: { i: ix }, lo, size, out } = P, n = size.map(s => Math.max(1, Math.round(s / h))), H = size.map((s, d) => s / n[d]), [nx, ny, nz] = n, cells = nx * ny * nz, ox = nx * 2, oy = ny * 2, oct = cells * 8
  const F = [0, 1, 2].map(() => new Uint8Array(oct)), S = [0, 1, 2].map(() => new Uint8Array(oct)), C = [0, 1, 2].map(() => new Uint8Array(oct)), step = [1, ox, ox * oy], UNIT = 60; let bad = 0, cols = 0
  for (let a = 0; a < 3; a++) {
    const p = (a + 1) % 3, q = (a + 2) % 3, np = n[p] * SUB, nq = n[q] * SUB, dp = H[p] / SUB, dq = H[q] / SUB, ep = 0.5 + 0.0137, eq = 0.5 - 0.0173
    const head = new Int32Array(np * nq).fill(-1), Z = [], G = [], NX = []; const f = F[a], c = C[a], s = S[a], ho = H[a] / 2, no = n[a] * 2
    for (let t = 0; t < ix.length; t += 3) {
      let A = ix[t] * 3, B = ix[t + 1] * 3, D = ix[t + 2] * 3; const ax = (X[A + p] - lo[p]) / dp - ep, ay = (X[A + q] - lo[q]) / dq - eq, bx = (X[B + p] - lo[p]) / dp - ep, by = (X[B + q] - lo[q]) / dq - eq, cx = (X[D + p] - lo[p]) / dp - ep, cy = (X[D + q] - lo[q]) / dq - eq
      const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(det) < 1e-12) continue
      const i0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), i1 = Math.min(np - 1, Math.floor(Math.max(ax, bx, cx))), j0 = Math.max(0, Math.ceil(Math.min(ay, by, cy))), j1 = Math.min(nq - 1, Math.floor(Math.max(ay, by, cy))); if (i0 > i1 || j0 > j1) continue
      const az = X[A + a] - lo[a], bz = X[B + a] - lo[a], cz = X[D + a] - lo[a], sg = det > 0 ? 1 : -1
      const e1 = [X[B] - X[A], X[B + 1] - X[A + 1], X[B + 2] - X[A + 2]], e2 = [X[D] - X[A], X[D + 1] - X[A + 1], X[D + 2] - X[A + 2]], N = cross(e1, e2), na = Math.abs(N[a]) / (Math.hypot(...N) || 1)
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const u = side(bx, by, cx, cy, i, j) * sg, v = side(cx, cy, ax, ay, i, j) * sg, w = side(ax, ay, bx, by, i, j) * sg
        if (u < 0 || v < 0 || w < 0 || u === 0 && !edge(bx, by, cx, cy, sg) || v === 0 && !edge(cx, cy, ax, ay, sg) || w === 0 && !edge(ax, ay, bx, by, sg)) continue
        const m = u + v + w; if (!(m > 0)) continue
        const k = j * np + i; Z.push((u * az + v * bz + w * cz) / m); G.push(-sg * out); NX.push(na, head[k]); head[k] = Z.length - 1
      }
    }
    const list = []
    for (let k = 0; k < head.length; k++) {
      if (head[k] < 0) continue
      cols++; list.length = 0; for (let r = head[k]; r >= 0; r = NX[r * 2 + 1]) list.push(r); list.sort((x, y) => Z[x] - Z[y] || G[y] - G[x])
      const i = k % np, j = (k / np) | 0, base = ((i * 2 / SUB) | 0) * step[p] + ((j * 2 / SUB) | 0) * step[q], st = step[a]; let depth = 0, from = 0, fr = 0, wrong = false
      const span = (z0, z1, T, sign) => { z0 = clamp(z0 / ho, 0, no); z1 = clamp(z1 / ho, 0, no); for (let o = Math.min(no - 1, z0 | 0); o < z1; o++) { const g = Math.min(z1, o + 1) - Math.max(z0, o); if (g > 0) T[base + o * st] += Math.round(g * UNIT) * sign } }
      for (const r of list) {
        const was = depth; depth += G[r]; if (depth < 0) wrong = true
        if (was <= 0 && depth > 0) { from = Z[r]; fr = r } else if (was > 0 && depth <= 0) {
          const to = Z[r]; if (to - from < 1e-7) continue
          span(from, to, f, 1); for (const z of [from, to]) { if (z < -1e-6 * ho || z > (no + 1e-6) * ho) continue; const o = base + Math.min(no - 1, Math.max(0, (z / ho) | 0)) * st; if (c[o] < 250) c[o]++ }
          if (P.skin > 0) { const n0 = NX[fr * 2], n1 = NX[r * 2], w0 = n0 > 0.35 ? P.skin / n0 : 0, w1 = n1 > 0.35 ? P.skin / n1 : 0; if (w0 + w1 >= to - from) span(from, to, s, 1); else { if (w0) span(from, from + w0, s, 1); if (w1) span(to - w1, to, s, 1) } }
        }
      }
      if (depth !== 0 || wrong) bad++
    }
  }
  if (bad > Math.max(3, cols * 0.01)) throw named('BadMesh', 'This surface has gaps or is inside out in places, so it does not close around a solid. Rebuild the part, then test it again.')
  // Per eighth, trust the direction that meets the surface most squarely.
  const W = new Float32Array(oct), Q = P.levels, core = P.core, full = (SUB / 2) ** 2 * UNIT; let fill = 0
  for (let k = 0; k < cells; k++) for (let o = 0; o < 8; o++) {
    const i = k % nx, j = ((k / nx) | 0) % ny, l = (k / nx / ny) | 0, at = i * 2 + (o & 1) + (j * 2 + (o >> 1 & 1)) * ox + (l * 2 + (o >> 2)) * ox * oy
    const a = C[0][at] ** 2, b = C[1][at] ** 2, c = C[2][at] ** 2, s = a + b + c, q = (s ? (a * F[0][at] + b * F[1][at] + c * F[2][at]) / s : (F[0][at] + F[1][at] + F[2][at]) / 3) / full; if (q < 0.01) continue
    fill += q; let w = Math.min(1, q); if (core < 1) { const sk = Math.min(w, Math.max(S[0][at], S[1][at], S[2][at]) / full); w = sk + (w - sk) * core }
    let best = 0, e = 9; for (let g = 0; g < Q.length; g++) { const d = Math.abs(Q[g] - w); if (d < e) { e = d; best = g } } W[k * 8 + o] = Q[best]
  }
  return { n, H, W, volume: fill * H[0] * H[1] * H[2] / 8, cells }
}
// Same edge, same answer from both triangles that share it.
function side(ax, ay, bx, by, px, py) { return ax < bx || ax === bx && ay < by ? (bx - ax) * (py - ay) - (by - ay) * (px - ax) : -((ax - bx) * (py - by) - (ay - by) * (px - bx)) }
const edge = (ax, ay, bx, by, s) => { const dx = (bx - ax) * s, dy = (by - ay) * s; return dy > 0 || dy === 0 && dx < 0 }

// ---------- one brick ----------
const G1 = 1 / Math.sqrt(3), CN = [0, 1, 2, 3, 4, 5, 6, 7].map(o => [o & 1 ? 1 : -1, o >> 1 & 1 ? 1 : -1, o >> 2 ? 1 : -1])
export const elastic = (E, nu) => { const c = E / (1 + nu) / (1 - 2 * nu); return { l: c * nu, m: E / 2 / (1 + nu) } }
// Everything about a brick size that does not depend on the fill.
function brick(H, nu) {
  const { l, m } = elastic(1, nu), J = H[0] * H[1] * H[2] / 8, D = [l + 2 * m, l, l, l, l + 2 * m, l, l, l, l + 2 * m], B = [], K = [], Qd = []
  const DB = b => { const o = new Float64Array(6 * 24); for (let c = 0; c < 24; c++) { for (let r = 0; r < 3; r++) o[r * 24 + c] = D[r * 3] * b[c] + D[r * 3 + 1] * b[24 + c] + D[r * 3 + 2] * b[48 + c]; for (let r = 3; r < 6; r++) o[r * 24 + c] = m * b[r * 24 + c] } return o }
  const put = (b, c, gx, gy, gz, w) => { b[c] = gx; b[w + c + 1] = gy; b[2 * w + c + 2] = gz; b[3 * w + c] = gy; b[3 * w + c + 1] = gx; b[4 * w + c + 1] = gz; b[4 * w + c + 2] = gy; b[5 * w + c] = gz; b[5 * w + c + 2] = gx }
  const PD = [0, 1, 2].map(d => { const b = new Float64Array(18), g = [0, 0, 0]; g[d] = -2 * G1 * 2 / H[d]; put(b, 0, ...g, 3); return b }) // gradient of 1 - s^2 at s = +G1, per displacement direction
  for (let g = 0; g < 8; g++) {
    const b = new Float64Array(144), [x, y, z] = CN[g].map(v => v * G1); for (let a = 0; a < 8; a++) { const [X, Y, Z] = CN[a]; put(b, a * 3, X * (1 + Y * y) * (1 + Z * z) / 4 / H[0], Y * (1 + X * x) * (1 + Z * z) / 4 / H[1], Z * (1 + X * x) * (1 + Y * y) / 4 / H[2], 24) }
    const db = DB(b), k = new Float64Array(576); for (let r = 0; r < 24; r++) for (let c = r; c < 24; c++) { let s = 0; for (let e = 0; e < 6; e++) s += b[e * 24 + r] * db[e * 24 + c]; k[r * 24 + c] = s * J }
    B.push(b); K.push(k); Qd.push(PD.map(p => { const q = new Float64Array(72); for (let r = 0; r < 3; r++) for (let c = 0; c < 24; c++) { let s = 0; for (let e = 0; e < 6; e++) s += p[e * 3 + r] * db[e * 24 + c]; q[r * 24 + c] = s * J } return q }))
  }
  const Gam = [0, 1, 2].map(d => [0, 1, 2].map(e => { const o = new Float64Array(9), a = PD[d], b = PD[e]; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { let s = 0; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) s += a[i * 3 + r] * D[i * 3 + j] * b[j * 3 + c]; for (let i = 3; i < 6; i++) s += a[i * 3 + r] * m * b[i * 3 + c]; o[r * 3 + c] = s * J } return o }))
  return { H, B, K, Qd, Gam, m, J }
}
const A9 = new Float64Array(81), R9 = new Float64Array(9 * 24)
function brickK(b, w, at) { // stiffness for weights w[at..at+8], extra modes already folded in
  const K = new Float64Array(576); let W = 0, top = 0; for (let g = 0; g < 8; g++) { W += w[at + g]; top = Math.max(top, w[at + g]) } if (!W) return K
  A9.fill(0); R9.fill(0); const floor = top * 0.004, wt = [0, 0, 0, 0, 0, 0, 0, 0], mean = [0, 0, 0]; W = 0; for (let g = 0; g < 8; g++) { wt[g] = Math.max(floor, w[at + g]); W += wt[g] } // a whisper of stiffness in empty eighths keeps every corner tied
  for (let g = 0; g < 8; g++) for (let d = 0; d < 3; d++) mean[d] += wt[g] * CN[g][d] / W
  for (let g = 0; g < 8; g++) {
    const q = wt[g], k = b.K[g]; for (let r = 0; r < 24; r++) for (let c = r; c < 24; c++) K[r * 24 + c] += q * k[r * 24 + c]
    for (let d = 0; d < 3; d++) { const f = q * (CN[g][d] - mean[d]), s = b.Qd[g][d]; for (let r = 0; r < 3; r++) { const o = (d * 3 + r) * 24, i = r * 24; for (let c = 0; c < 24; c++) R9[o + c] += f * s[i + c] }
      for (let e = 0; e <= d; e++) { const h = f * (CN[g][e] - mean[e]), G = b.Gam[d][e]; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) A9[(d * 3 + r) * 9 + e * 3 + c] += h * G[r * 3 + c] } }
  }
  for (let r = 0; r < 9; r++) A9[r * 10] += 1e-5 * W * b.Gam[(r / 3) | 0][(r / 3) | 0][(r % 3) * 4]
  for (let i = 0; i < 9; i++) { // Cholesky, applied to the right-hand sides on the way
    for (let j = 0; j <= i; j++) { let s = A9[i * 9 + j]; for (let k = 0; k < j; k++) s -= A9[i * 9 + k] * A9[j * 9 + k]; A9[i * 9 + j] = i === j ? Math.sqrt(Math.max(s, 1e-300)) : s / A9[j * 10] }
    for (let k = 0; k < i; k++) { const f = A9[i * 9 + k]; if (f) for (let c = 0; c < 24; c++) R9[i * 24 + c] -= f * R9[k * 24 + c] } const v = 1 / A9[i * 10]; for (let c = 0; c < 24; c++) R9[i * 24 + c] *= v
  }
  for (let i = 0; i < 9; i++) for (let r = 0; r < 24; r++) { const f = R9[i * 24 + r]; if (f) for (let c = r; c < 24; c++) K[r * 24 + c] -= f * R9[i * 24 + c] }
  for (let r = 0; r < 24; r++) for (let c = 0; c < r; c++) K[r * 24 + c] = K[c * 24 + r]
  return K
}

// ---------- one grid ----------
export function level(n, H, W, nu) {
  const cells = n[0] * n[1] * n[2], act = [], b = brick(H, nu), kinds = new Map(), Ks = [], kind = new Int32Array(cells).fill(-1)
  for (let k = 0; k < cells; k++) {
    const o = k * 8; if (!(W[o] || W[o + 1] || W[o + 2] || W[o + 3] || W[o + 4] || W[o + 5] || W[o + 6] || W[o + 7])) continue
    const key = W[o] === W[o + 1] && W[o] === W[o + 2] && W[o] === W[o + 3] && W[o] === W[o + 4] && W[o] === W[o + 5] && W[o] === W[o + 6] && W[o] === W[o + 7] ? W[o] : W.subarray(o, o + 8).join()
    let q = kinds.get(key); if (q === undefined) { kinds.set(key, q = Ks.length); Ks.push(brickK(b, W, o)) } kind[k] = q; act.push(k)
  }
  return Object.assign(number({ n, kind, Ks, act: Int32Array.from(act) }), { H, W, b, top: 1 })
}
// Gives every corner of a used brick a number.
function number({ n, kind, Ks, act }) {
  const [nx, ny, nz] = n, mx = nx + 1, mxy = mx * (ny + 1), id = new Int32Array(mxy * (nz + 1)).fill(-1), corner = [0, 1, 2, 3, 4, 5, 6, 7].map(o => (o & 1) + (o >> 1 & 1) * mx + (o >> 2) * mxy)
  for (const k of act) { const at = k % nx + (((k / nx) | 0) % ny) * mx + ((k / nx / ny) | 0) * mxy; for (let c = 0; c < 8; c++) id[at + corner[c]] = 0 }
  let N = 0; for (let k = 0; k < id.length; k++) if (id[k] === 0) id[k] = N++
  const grid = new Int32Array(N); for (let k = 0; k < id.length; k++) if (id[k] >= 0) grid[id[k]] = k
  return { n, kind, Ks, act, id, N, grid, mx, mxy, corner }
}
// Rows of the stiffness matrix. Nodes with the same surroundings share one set of numbers.
function assemble(L) {
  const { n: [nx, ny, nz], kind, Ks, id, N, grid, mx, mxy } = L, ptr = new Int32Array(N + 1), row = new Int32Array(N), mid = new Int32Array(N), kd = new Int32Array(N); let cols = new Int32Array(N * 27), val = new Float64Array(243 * 512), used = 0, nc = 0
  const known = new Map(), inv = [], T = new Float64Array(243), has = new Uint8Array(27), ks = new Int32Array(8), nodeOff = []; for (let c = 0; c < 27; c++) nodeOff.push((c % 3 - 1) + (((c / 3) | 0) % 3 - 1) * mx + (((c / 9) | 0) - 1) * mxy)
  for (let v = 0; v < N; v++) {
    const g = grid[v], i = g % mx, j = ((g / mx) | 0) % (ny + 1), l = (g / mxy) | 0; let key = ''
    for (let o = 0; o < 8; o++) { const ci = i - (o & 1), cj = j - (o >> 1 & 1), cl = l - (o >> 2); ks[o] = ci < 0 || cj < 0 || cl < 0 || ci >= nx || cj >= ny || cl >= nz ? -1 : kind[ci + nx * (cj + ny * cl)]; key += ks[o] + ',' }
    let q = known.get(key)
    if (q === undefined) {
      T.fill(0); has.fill(0)
      for (let o = 0; o < 8; o++) { if (ks[o] < 0) continue; const K = Ks[ks[o]], x0 = -(o & 1), y0 = -(o >> 1 & 1), z0 = -(o >> 2); for (let c = 0; c < 8; c++) { const nb = x0 + (c & 1) + 1 + (y0 + (c >> 1 & 1) + 1) * 3 + (z0 + (c >> 2) + 1) * 9; has[nb] = 1; for (let r = 0; r < 3; r++) for (let s = 0; s < 3; s++) T[nb * 9 + r * 3 + s] += K[(o * 3 + r) * 24 + c * 3 + s] } }
      if (used + 243 > val.length) { const w = new Float64Array(val.length * 2); w.set(val); val = w }
      const nbs = []; q = { at: used, nbs, m: 0 }; for (let c = 0; c < 27; c++) if (has[c]) { if (c === 13) q.m = nbs.length; nbs.push(c); val.set(T.subarray(c * 9, c * 9 + 9), used); used += 9 }
      q.inv = inv.length / 9; inv.push(...inv3(T, 117)); known.set(key, q)
    }
    row[v] = q.at; kd[v] = q.inv * 9; ptr[v] = nc; mid[v] = nc + q.m; for (const c of q.nbs) cols[nc++] = id[g + nodeOff[c]]
  }
  ptr[N] = nc; L.ptr = ptr; L.row = row; L.mid = mid; L.kd = kd; L.cols = cols.slice(0, nc); L.val = val.slice(0, used); L.inv = Float64Array.from(inv); L.kinds = known.size
  L.x = new Float64Array(N * 3); L.r = new Float64Array(N * 3); L.f = new Float64Array(N * 3)
}
function inv3(a, o) { const [A, B, C, D, E, F, G, H, I] = a.subarray(o, o + 9), p = E * I - F * H, q = F * G - D * I, r = D * H - E * G, d = 1 / (A * p + B * q + C * r); return [p * d, (C * H - B * I) * d, (B * F - C * E) * d, q * d, (A * I - C * G) * d, (C * D - A * F) * d, r * d, (B * G - A * H) * d, (A * E - B * D) * d] }

function apply(L, x, y) {
  const { N, ptr, cols, row, val } = L
  for (let v = 0, o = 0; v < N; v++) { let a = 0, b = 0, c = 0, k = row[v]; for (let p = ptr[v], e = ptr[v + 1]; p < e; p++, k += 9) { const j = cols[p] * 3, X = x[j], Y = x[j + 1], Z = x[j + 2]; a += val[k] * X + val[k + 1] * Y + val[k + 2] * Z; b += val[k + 3] * X + val[k + 4] * Y + val[k + 5] * Z; c += val[k + 6] * X + val[k + 7] * Y + val[k + 8] * Z } y[o++] = a; y[o++] = b; y[o++] = c }
}
// First sweep from zero: solves the lower half exactly, so what is left over is just minus the upper half.
function down(L, f, x, r) {
  const { N, ptr, mid, cols, row, val, inv, kd } = L
  for (let v = 0; v < N; v++) { const o = v * 3; let a = f[o], b = f[o + 1], c = f[o + 2], k = row[v]; for (let p = ptr[v], e = mid[v]; p < e; p++, k += 9) { const j = cols[p] * 3, X = x[j], Y = x[j + 1], Z = x[j + 2]; a -= val[k] * X + val[k + 1] * Y + val[k + 2] * Z; b -= val[k + 3] * X + val[k + 4] * Y + val[k + 5] * Z; c -= val[k + 6] * X + val[k + 7] * Y + val[k + 8] * Z } const d = kd[v]; x[o] = inv[d] * a + inv[d + 1] * b + inv[d + 2] * c; x[o + 1] = inv[d + 3] * a + inv[d + 4] * b + inv[d + 5] * c; x[o + 2] = inv[d + 6] * a + inv[d + 7] * b + inv[d + 8] * c }
  for (let v = 0, o = 0; v < N; v++) { let a = 0, b = 0, c = 0, p = mid[v] + 1, k = row[v] + (p - ptr[v]) * 9; for (const e = ptr[v + 1]; p < e; p++, k += 9) { const j = cols[p] * 3, X = x[j], Y = x[j + 1], Z = x[j + 2]; a -= val[k] * X + val[k + 1] * Y + val[k + 2] * Z; b -= val[k + 3] * X + val[k + 4] * Y + val[k + 5] * Z; c -= val[k + 6] * X + val[k + 7] * Y + val[k + 8] * Z } r[o++] = a; r[o++] = b; r[o++] = c }
}
function up(L, f, x) {
  const { N, ptr, mid, cols, row, val, inv, kd } = L
  for (let v = N - 1; v >= 0; v--) { const o = v * 3; let a = f[o], b = f[o + 1], c = f[o + 2], k = row[v]; const m = mid[v]; for (let p = ptr[v], e = ptr[v + 1]; p < e; p++, k += 9) { if (p === m) continue; const j = cols[p] * 3, X = x[j], Y = x[j + 1], Z = x[j + 2]; a -= val[k] * X + val[k + 1] * Y + val[k + 2] * Z; b -= val[k + 3] * X + val[k + 4] * Y + val[k + 5] * Z; c -= val[k + 6] * X + val[k + 7] * Y + val[k + 8] * Z } const d = kd[v]; x[o] = inv[d] * a + inv[d + 1] * b + inv[d + 2] * c; x[o + 1] = inv[d + 3] * a + inv[d + 4] * b + inv[d + 5] * c; x[o + 2] = inv[d + 6] * a + inv[d + 7] * b + inv[d + 8] * c }
}

// ---------- multigrid ----------
// Eight bricks become one. Its stiffness is exactly what the eight give when their corners follow the big brick, so a coarse grid never over-corrects.
const maps = new Map()
function spread(f) { // per child and factor: weight of each big corner at each small corner
  const key = f.join(); let T = maps.get(key); if (T) return T
  T = CN.map((_, child) => { const w = new Float64Array(64); for (let i = 0; i < 8; i++) for (let a = 0; a < 8; a++) { let q = 1; for (let d = 0; d < 3; d++) { const s = f[d] === 2 ? ((child >> d & 1) + (i >> d & 1)) / 2 : i >> d & 1; q *= a >> d & 1 ? s : 1 - s } w[i * 8 + a] = q } return w }); maps.set(key, T); return T
}
const HALF = new Float64Array(24 * 24)
function merge(Ks, kids, at, T) {
  const K = new Float64Array(576)
  for (let c = 0; c < 8; c++) {
    if (kids[at + c] < 0) continue; const k = Ks[kids[at + c]], t = T[c]; HALF.fill(0)
    for (let j = 0; j < 8; j++) for (let b = 0; b < 8; b++) { const w = t[j * 8 + b]; if (w) for (let r = 0; r < 24; r++) { const o = r * 24, p = o + b * 3, q = o + j * 3; HALF[p] += w * k[q]; HALF[p + 1] += w * k[q + 1]; HALF[p + 2] += w * k[q + 2] } }
    for (let i = 0; i < 8; i++) for (let a = 0; a < 8; a++) { const w = t[i * 8 + a]; if (w) for (let d = 0; d < 3; d++) { const o = (a * 3 + d) * 24, q = (i * 3 + d) * 24; for (let e = 0; e < 24; e++) K[o + e] += w * HALF[q + e] } }
  }
  return K
}
function coarsen(L) {
  const { n, act, grid, N, mx, mxy } = L, f = n.map(v => v > 2 ? 2 : 1); if (f.every(v => v === 1)) return null
  const m = n.map((v, d) => Math.ceil(v / f[d])), cells = m[0] * m[1] * m[2], kids = new Int32Array(cells * 8).fill(-1), kind = new Int32Array(cells).fill(-1), Ks = [], known = new Map(), T = spread(f), own = []
  for (const k of act) { const p = [k % n[0], ((k / n[0]) | 0) % n[1], (k / n[0] / n[1]) | 0]; let c = 0, at = 0, s = 1; for (let d = 0; d < 3; d++) { c += (f[d] === 2 ? p[d] >> 1 : p[d]) * s; s *= m[d]; if (f[d] === 2) at |= (p[d] & 1) << d } if (kind[c] < 0) { kind[c] = 0; own.push(c) } kids[c * 8 + at] = L.kind[k] }
  own.sort((a, b) => a - b); for (const c of own) { const key = kids.subarray(c * 8, c * 8 + 8).join(); let q = known.get(key); if (q === undefined) { known.set(key, q = Ks.length); Ks.push(merge(L.Ks, kids, c * 8, T)) } kind[c] = q }
  const C = number({ n: m, kind, Ks, act: Int32Array.from(own) }), pa = new Int32Array(N * 8), pw = new Float64Array(N * 8), pc = new Uint8Array(N)
  for (let v = 0; v < N; v++) { const g = grid[v], q = [g % mx, ((g / mx) | 0) % (n[1] + 1), (g / mxy) | 0]; let c = [[0, 1]], s = 1; for (let d = 0; d < 3; d++) { const e = f[d] === 1 ? [[q[d], 1]] : q[d] & 1 ? [[q[d] >> 1, 0.5], [(q[d] >> 1) + 1, 0.5]] : [[q[d] >> 1, 1]]; c = c.flatMap(([a, w]) => e.map(([i, u]) => [a + i * s, w * u])); s *= m[d] + 1 }
    for (const [a, w] of c) { const j = C.id[a]; if (j >= 0) { pa[v * 8 + pc[v]] = j; pw[v * 8 + pc[v]++] = w } } }
  L.pa = pa; L.pw = pw; L.pc = pc
  return C
}
// Order nodes outwards from one end, so the exact solver has little to fill in.
function order(L) {
  const { N, ptr, cols } = L, sweep = s => { const o = [], got = new Uint8Array(N); for (let from = s, scan = 0; ;) { got[from] = 1; o.push(from); for (let h = o.length - 1; h < o.length; h++) { const v = o[h], a = []; for (let p = ptr[v]; p < ptr[v + 1]; p++) if (!got[cols[p]]) { got[cols[p]] = 1; a.push(cols[p]) } a.sort((x, y) => ptr[x + 1] - ptr[x] - ptr[y + 1] + ptr[y]); o.push(...a) } while (scan < N && got[scan]) scan++; if (scan === N) return o; from = scan } }
  let o = sweep(0); o = sweep(o[N - 1]); o = sweep(o[N - 1]).reverse(); const at = new Int32Array(N); o.forEach((v, i) => at[v] = i); const first = new Int32Array(N); let cost = 0
  for (let i = 0; i < N; i++) { let f = i; for (let p = ptr[o[i]]; p < ptr[o[i] + 1]; p++) f = Math.min(f, at[cols[p]]); first[i] = f; cost += 27 * (i - f + 1) ** 2 / 2 }
  return { o, at, first, cost }
}
function factor(L, { o, at, first }) {
  const n = L.N * 3, beg = new Float64Array(n + 1), fst = new Int32Array(n); let s = 0; for (let i = 0; i < n; i++) { fst[i] = first[(i / 3) | 0] * 3; beg[i] = s; s += i - fst[i] + 1 } beg[n] = s
  const A = new Float64Array(s); for (let i = 0; i < L.N; i++) { const v = o[i]; let k = L.row[v]; for (let p = L.ptr[v]; p < L.ptr[v + 1]; p++, k += 9) { const j = at[L.cols[p]]; if (j > i) continue; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { const R = i * 3 + r, C = j * 3 + c; if (C <= R) A[beg[R] + C - fst[R]] = L.val[k + r * 3 + c] } } }
  for (let i = 0; i < n; i++) {
    const bi = beg[i] - fst[i]; let d = A[bi + i]
    for (let j = fst[i]; j < i; j++) { const bj = beg[j] - fst[j]; let q = A[bi + j]; for (let k = Math.max(fst[i], fst[j]); k < j; k++) q -= A[bi + k] * A[bj + k]; q /= A[bj + j]; A[bi + j] = q; d -= q * q }
    A[bi + i] = Math.sqrt(Math.max(d, 1e-30))
  }
  const y = new Float64Array(n)
  return (f, x) => {
    for (let i = 0; i < n; i++) { const v = o[(i / 3) | 0] * 3 + i % 3, b = beg[i] - fst[i]; let q = f[v]; for (let k = fst[i]; k < i; k++) q -= A[b + k] * y[k]; y[i] = q / A[b + i] }
    for (let i = n - 1; i >= 0; i--) { const b = beg[i] - fst[i], q = y[i] /= A[b + i]; for (let k = fst[i]; k < i; k++) y[k] -= A[b + k] * q }
    for (let i = 0; i < n; i++) x[o[(i / 3) | 0] * 3 + i % 3] = y[i]
  }
}
// Supports are stiff springs spread over the held surface, tied to the surface itself and not to the grid corners around it.
function hold(L, lo, spots, stiff) {
  const add = new Map(); for (const t of spots) { const w = new Float64Array(8), cell = onto(L, lo, t, (v, q, k, o) => { w[o] = q }, 0); if (cell < 0) continue; let M = add.get(cell); if (!M) add.set(cell, M = new Float64Array(64)); for (let a = 0; a < 8; a++) if (w[a]) for (let b = 0; b < 8; b++) M[a * 8 + b] += stiff * t[6] * w[a] * w[b] }
  for (const [k, M] of add) { const K = L.Ks[L.kind[k]].slice(); for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) for (let d = 0; d < 3; d++) K[(a * 3 + d) * 24 + b * 3 + d] += M[a * 8 + b]; L.kind[k] = L.Ks.length; L.Ks.push(K) }
}
export async function hierarchy(L, tick, lo, spots, stiff) {
  const Ls = [L]; hold(L, lo, spots, stiff); assemble(L); await tick()
  for (;;) { const C = Ls.at(-1); if (C.N < 6000) { const o = order(C); const next = o.cost > 1.5e8 && Ls.length < 8 ? coarsen(C) : null; if (!next) { C.direct = factor(C, o); break } assemble(next); Ls.push(next) } else { const next = coarsen(C); if (!next) { C.direct = factor(C, order(C)); break } assemble(next); Ls.push(next) } await tick() }
  return Ls
}
function cycle(Ls, i, f, x) {
  const L = Ls[i]; if (L.direct) return L.direct(f, x)
  const C = Ls[i + 1], { pa, pw, pc, N } = L, r = L.r, cf = C.f, cx = C.x; down(L, f, x, r); cf.fill(0)
  for (let v = 0; v < N; v++) { const o = v * 3, a = r[o], b = r[o + 1], c = r[o + 2]; for (let e = v * 8, z = e + pc[v]; e < z; e++) { const j = pa[e] * 3, w = pw[e]; cf[j] += w * a; cf[j + 1] += w * b; cf[j + 2] += w * c } }
  cycle(Ls, i + 1, cf, cx)
  for (let v = 0; v < N; v++) { const o = v * 3; let a = 0, b = 0, c = 0; for (let e = v * 8, z = e + pc[v]; e < z; e++) { const j = pa[e] * 3, w = pw[e]; a += w * cx[j]; b += w * cx[j + 1]; c += w * cx[j + 2] } x[o] += a; x[o + 1] += b; x[o + 2] += c }
  up(L, f, x)
}
const inner = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s }
// Conjugate gradients. past: earlier answers on the same grid. Any force that mixes earlier ones is found without iterating.
export async function solve(Ls, b, { past = [], tol = 1e-5, max = 400, tick, onStep }) {
  const L = Ls[0], n = b.length, x = new Float64Array(n), r = b.slice(), z = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n)
  for (const s of past) { const a = inner(s.x, r) / s.e; for (let i = 0; i < n; i++) { x[i] += a * s.x[i]; r[i] -= a * s.b[i] } }
  cycle(Ls, 0, b, z); const goal = tol * tol * Math.abs(inner(b, z)); if (!(goal > 0)) return { x, it: 0 }
  cycle(Ls, 0, r, z); p.set(z); let rz = inner(r, z), it = 0; const start = Math.max(rz, goal * 1.01)
  while (rz > goal && it < max) {
    apply(L, p, q); const pq = inner(p, q); if (!(pq > 0)) break
    const a = rz / pq; for (let i = 0; i < n; i++) { x[i] += a * p[i]; r[i] -= a * q[i] } cycle(Ls, 0, r, z); const nz = inner(r, z), be = nz / rz; rz = nz; for (let i = 0; i < n; i++) p[i] = z[i] + be * p[i]
    it++; onStep?.(clamp(Math.log(start / rz) / Math.log(start / goal), 0, 1), it); await tick()
  }
  if (!Number.isFinite(rz) || rz > goal * 1e4) throw named('NoAnswer', 'The numbers did not settle. The part may be held at too small a spot, or be made of pieces that barely touch.')
  return { x, it }
}
// Keep an answer so that later ones can lean on it (each new one is made independent of the rest).
export function remember(Ls, past, x, b) {
  const X = x.slice(), B = new Float64Array(b.length); apply(Ls[0], X, B); const e0 = inner(X, B)
  for (const s of past) { const a = inner(X, s.b) / s.e; for (let i = 0; i < X.length; i++) { X[i] -= a * s.x[i]; B[i] -= a * s.b[i] } }
  const e = inner(X, B); if (e > 1e-7 * e0) { past.push({ x: X, b: B, e }); if (past.length > 7) past.shift() }
}

// ---------- supports and loads ----------
const HOLD = 30 // support stiffness: a held face gives as much as a thirtieth of a brick would
// Small tiles of surface: [x,y,z, nx,ny,nz, area] in the grid's own frame.
export function tiles(P, spec, h) {
  const { X, R, T, part: { i: ix } } = P, out = [], list = spec.triangles || Array.from({ length: T.nt }, (_, t) => t), c = spec.point && spec.radius > 0 ? R.map(r => dot(r, spec.point)) : null, rad = c ? spec.radius : Infinity, tri = []; let whole = 0; for (const t of list) whole += T.A[t]
  const s = Math.max(1e-3, Math.min(Math.max(h * 0.7, Math.sqrt(whole / 9000)), c ? Math.max(rad / 4, h / 8) : Infinity)) // never cut off half way: one big tile left over would act as one hard pin
  const pt = k => [X[k * 3], X[k * 3 + 1], X[k * 3 + 2]]
  for (const t of list) {
    if (T.A[t] < 1e-10) continue
    const N = [T.N[t * 3], T.N[t * 3 + 1], T.N[t * 3 + 2]], n = R.map(r => dot(r, N) * P.out); tri.push([pt(ix[t * 3]), pt(ix[t * 3 + 1]), pt(ix[t * 3 + 2])])
    while (tri.length) {
      const [a, b, d] = tri.pop(), ab = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), bd = Math.hypot(b[0] - d[0], b[1] - d[1], b[2] - d[2]), da = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]), L = Math.max(ab, bd, da), g = [0, 1, 2].map(e => (a[e] + b[e] + d[e]) / 3)
      const far = c ? Math.hypot(g[0] - c[0], g[1] - c[1], g[2] - c[2]) : 0; if (far > rad + L) continue
      if (L > s && out.length < 400000) { const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]; if (L === ab) { const e = m(a, b); tri.push([a, e, d], [e, b, d]) } else if (L === bd) { const e = m(b, d); tri.push([a, b, e], [a, e, d]) } else { const e = m(d, a); tri.push([a, b, e], [e, b, d]) } continue }
      if (far <= rad) out.push([...g, ...n, Math.hypot(...cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [d[0] - a[0], d[1] - a[1], d[2] - a[2]])) / 2])
    }
  }
  return out
}
// The brick under a surface point, moved inwards a little when that brick is nearly empty. Calls hit(node, weight).
function onto(L, lo, t, hit, need = 2.4) {
  const { n, H, W, kind, id, mx, mxy, corner } = L, small = Math.min(...H)
  for (const back of [1e-4, 0.35, 0.7, 1.1]) {
    const u = [0, 1, 2].map(d => clamp((t[d] - t[3 + d] * back * small - lo[d]) / H[d], 0, n[d] - 1e-9)), c = u.map(Math.floor), k = c[0] + n[0] * (c[1] + n[1] * c[2]); if (kind[k] < 0) continue
    let w = 0; for (let o = 0; o < 8; o++) w += W[k * 8 + o]; if (w < need * L.top && back < 1.1) continue
    const f = u.map((v, d) => v - c[d]), at = c[0] + c[1] * mx + c[2] * mxy; for (let o = 0; o < 8; o++) { const q = (o & 1 ? f[0] : 1 - f[0]) * (o >> 1 & 1 ? f[1] : 1 - f[1]) * (o >> 2 ? f[2] : 1 - f[2]); if (q > 1e-6) hit(id[at + corner[o]], q, k, o) } return k
  }
  return -1
}

// ---------- the whole job on one grid ----------
// Bricks that hang together through a shared face, starting from the supports.
function joined(L, seeds) { const { n: [nx, ny, nz], kind } = L, got = new Uint8Array(kind.length), q = []; for (const k of seeds) if (k >= 0 && !got[k]) { got[k] = 1; q.push(k) } while (q.length) { const k = q.pop(), i = k % nx, j = ((k / nx) | 0) % ny, l = (k / nx / ny) | 0; const go = m => { if (kind[m] >= 0 && !got[m]) { got[m] = 1; q.push(m) } }; if (i) go(k - 1); if (i < nx - 1) go(k + 1); if (j) go(k - nx); if (j < ny - 1) go(k + nx); if (l) go(k - nx * ny); if (l < nz - 1) go(k + nx * ny) } return got }

export async function system(P, h, mat, fixed, tick) {
  P.skin = mat.core < 1 ? mat.skin : 0; P.core = mat.core; const q = [0.25, 0.5, 0.75, 1]; P.levels = Float32Array.from(mat.core < 1 ? [0, mat.core / 2, mat.core, ...q.map(v => mat.core + (1 - mat.core) * v)] : [0, ...q])
  const g = voxelise(P, h); await tick(); let L = level(g.n, g.H, g.W, mat.nu); L.top = mat.core < 1 ? mat.core : 1; await tick()
  const held = fixed.map(f => tiles(P, f, Math.min(...g.H))), seeds = []; for (const s of held) { if (!s.length) throw named('BadSetup', 'Nothing is held there. Tap a face of the part to hold it.'); for (const t of s) seeds.push(onto(L, P.lo, t, () => {}, 0)) }
  const live = joined(L, seeds); let lost = 0; for (const k of L.act) if (!live[k]) { lost++; g.W.fill(0, k * 8, k * 8 + 8) } if (lost) { const top = L.top; L = level(g.n, g.H, g.W, mat.nu); L.top = top }
  const spots = held.flat(), stiff = HOLD / Math.min(...L.H), Ls = await hierarchy(L, tick, P.lo, spots, stiff)
  return { P, mat, L, Ls, stiff, lost, spots, past: [], g }
}
export function loadVector(S, loads) {
  const { L, P } = S, b = new Float64Array(L.N * 3), a = Math.min(...L.H); S.push = []
  for (const l of loads) {
    const s = tiles(P, l, a); if (!s.length) throw named('BadSetup', 'Nothing is pushed there. Tap a face of the part to push it.')
    const F = P.R.map(r => dot(r, l.force)), hits = []; let all = 0; for (const t of s) if (onto(L, P.lo, t, (v, w) => hits.push(v, w * t[6])) >= 0) all += t[6]
    if (!all) throw named('NotJoined', 'The place you push is not joined to the place you hold. They are separate pieces.')
    for (let e = 0; e < hits.length; e += 2) { const v = hits[e] * 3, w = hits[e + 1] / all / S.mat.E; b[v] += w * F[0]; b[v + 1] += w * F[1]; b[v + 2] += w * F[2] }
    S.push.push({ tiles: s, force: F, area: s.reduce((q, t) => q + t[6], 0) })
  }
  return b
}
// A closer look at the hot spot: a small box around it, cut into much finer bricks, whose cut sides follow the movement already found.
export async function closer(S, at, tick) {
  const { P, L, mat, spots } = S, h = Math.max(...L.H), c = P.R.map(r => dot(r, at)), R = 5 * h, lo = c.map((v, d) => Math.max(P.lo[d], v - R)), hi = c.map((v, d) => Math.min(P.hi[d], v + R)), size = hi.map((v, d) => v - lo[d]), fine = Math.max(h / 4, Math.cbrt(size[0] * size[1] * size[2] / 24000)); if (fine > 0.6 * h) return null
  const Q = { ...P, lo, hi, size }, g = voxelise(Q, fine), l = level(g.n, g.H, g.W, mat.nu); l.top = L.top; if (!l.act.length) return null; await tick()
  const inside = t => t[0] >= lo[0] && t[0] <= hi[0] && t[1] >= lo[1] && t[1] <= hi[1] && t[2] >= lo[2] && t[2] <= hi[2], pins = spots.filter(inside).map(t => [...t.slice(0, 6), t[6] * S.stiff]), cut = [], k = 100 / Math.min(...g.H)
  for (let d = 0; d < 3; d++) for (const s of [0, 1]) {
    if (s ? hi[d] > P.hi[d] - 1e-6 * h : lo[d] < P.lo[d] + 1e-6 * h) continue // a real outside face, not a cut
    const a = (d + 1) % 3, b = (d + 2) % 3, st = [1, g.n[0], g.n[0] * g.n[1]], w = k * g.H[a] * g.H[b] / 4
    for (let i = 0; i < g.n[a]; i++) for (let j = 0; j < g.n[b]; j++) if (l.kind[i * st[a] + j * st[b] + (s ? g.n[d] - 1 : 0) * st[d]] >= 0) for (const [e, f] of [[0.21, 0.21], [0.79, 0.21], [0.21, 0.79], [0.79, 0.79]]) { const t = [0, 0, 0, 0, 0, 0, w]; t[d] = s ? hi[d] : lo[d]; t[3 + d] = s ? 1 : -1; t[a] = lo[a] + (i + e) * g.H[a]; t[b] = lo[b] + (j + f) * g.H[b]; cut.push(t) }
  }
  if (!cut.length && !pins.length) return null
  return { S: { P: Q, L: l, mat, Ls: await hierarchy(l, tick, lo, [...pins, ...cut], 1) }, cut, inside, at: c, R, past: [] }
}
export async function look(S, Z, x, tick) {
  const { P, L, mat } = S, q = Z.S, b = new Float64Array(q.L.N * 3), u = [0, 0, 0]
  const move = t => { u[0] = u[1] = u[2] = 0; onto(L, P.lo, t, (v, w) => { for (let d = 0; d < 3; d++) u[d] += w * x[v * 3 + d] }, 0) }
  for (const t of Z.cut) { move(t); onto(q.L, q.P.lo, t, (v, w) => { for (let d = 0; d < 3; d++) b[v * 3 + d] += t[6] * w * u[d] }, 0) }
  for (const p of S.push) for (const t of p.tiles) if (Z.inside(t)) onto(q.L, q.P.lo, t, (v, w) => { for (let d = 0; d < 3; d++) b[v * 3 + d] += w * t[6] / p.area / mat.E * p.force[d] })
  return (await solve(q.Ls, b, { tick, tol: 1e-4 })).x
}
// Lays the closer stresses over the first ones, fading out before the cut sides.
export function overlay(S, Z, y, V, tensor) {
  const { P } = S, pick = [], w = [], pts = []; for (let p = 0; p < V.length / 3; p++) { let m = 0; for (let d = 0; d < 3; d++) m = Math.max(m, Math.abs(dot(P.R[d], [V[p * 3], V[p * 3 + 1], V[p * 3 + 2]]) - Z.at[d]) / Z.R); if (m < 0.75) { pick.push(p); w.push(m < 0.5 ? 1 : (0.75 - m) * 4); pts.push(V[p * 3], V[p * 3 + 1], V[p * 3 + 2]) } }
  const f = read(Z.S, y, Float32Array.from(pts)); pick.forEach((p, i) => { for (let d = 0; d < 6; d++) tensor[p * 6 + d] += w[i] * (f.tensor[i * 6 + d] - tensor[p * 6 + d]) })
}
export function reactions(S, x) { const { L, P, mat } = S, r = [0, 0, 0]; for (const t of S.spots) onto(L, P.lo, t, (v, w) => { for (let d = 0; d < 3; d++) r[d] -= S.stiff * t[6] * w * x[v * 3 + d] * mat.E }, 0); return [0, 1, 2].map(d => P.R[0][d] * r[0] + P.R[1][d] * r[1] + P.R[2][d] * r[2]) }

// ---------- reading the answer on the surface ----------
// The part's own mesh has corners only where its shape turns, too few to show a bend. This one is cut finer; the first points are the part's own.
export function finer(part, edge, most = 60000) {
  let v = Array.from(part.v), n = Array.from(part.n?.length === part.v.length ? part.n : new Float32Array(part.v.length)), ix = Array.from(part.i)
  for (let round = 0; round < 12 && ix.length / 3 < most; round++) {
    const mid = new Map(), out = []; let cut = false
    const half = (a, b) => { const x = v[a * 3] - v[b * 3], y = v[a * 3 + 1] - v[b * 3 + 1], z = v[a * 3 + 2] - v[b * 3 + 2]; if (Math.fround(x * x + y * y + z * z) <= edge * edge) return -1; const k = a < b ? a * 4194304 + b : b * 4194304 + a; let m = mid.get(k); if (m === undefined) { m = v.length / 3; mid.set(k, m); const p = [0, 1, 2].map(d => n[a * 3 + d] + n[b * 3 + d]), l = Math.hypot(...p) || 1; for (let d = 0; d < 3; d++) v.push((v[a * 3 + d] + v[b * 3 + d]) / 2); n.push(p[0] / l, p[1] / l, p[2] / l) } return m }
    for (let t = 0; t < ix.length; t += 3) {
      const a = ix[t], b = ix[t + 1], c = ix[t + 2], p = half(a, b), q = half(b, c), r = half(c, a), k = (p >= 0) + (q >= 0) + (r >= 0); if (k) cut = true
      if (!k) out.push(a, b, c); else if (k === 3) out.push(a, p, r, p, b, q, r, q, c, p, q, r)
      else if (k === 1) { if (p >= 0) out.push(a, p, c, p, b, c); else if (q >= 0) out.push(a, b, q, a, q, c); else out.push(a, b, r, r, b, c) }
      else if (p < 0) out.push(c, r, q, r, a, b, r, b, q); else if (q < 0) out.push(a, p, r, p, b, c, p, c, r); else out.push(b, q, p, q, c, a, q, a, p)
    }
    ix = out; if (!cut) break
  }
  return { v: Float32Array.from(v), n: Float32Array.from(n), i: Uint32Array.from(ix) }
}
// Movement (mm) and the six stresses (MPa) at surface points. Stress comes from a plane fitted through the best points of the bricks around it.
export function read(S, x, V, own) {
  const { L, P, mat } = S, { n: [nx, ny, nz], H, W, kind, id, mx, mxy, corner, b } = L, { R, lo } = P, nv = V.length / 3, U = new Float32Array(nv * 3), Sg = new Float32Array(nv * 6), { l, m } = elastic(mat.E, mat.nu), store = S.strain ??= new Map(), eps = new Map(), seen = new Map(), h = Math.min(...H)
  const strain = k => { // strain at the weighted middle of a brick
    let e = eps.get(k); if (e) return e
    let g = store.get(k); if (!g) { const B = new Float64Array(144), c = [0, 0, 0]; let w = 0; for (let o = 0; o < 8; o++) { const q = W[k * 8 + o]; if (!q) continue; w += q; const s = b.B[o]; for (let r = 0; r < 144; r++) B[r] += q * s[r]; for (let d = 0; d < 3; d++) c[d] += q * CN[o][d] * 0.5 } const i = k % nx, j = ((k / nx) | 0) % ny, z = (k / nx / ny) | 0; for (let r = 0; r < 144; r++) B[r] /= w
      g = { B, w: w / 8, c: [i + 0.5 + c[0] / w / 2, j + 0.5 + c[1] / w / 2, z + 0.5 + c[2] / w / 2], at: i + j * mx + z * mxy }; store.set(k, g) }
    e = { g, s: [0, 0, 0, 0, 0, 0] }; for (let c = 0; c < 8; c++) { const v = id[g.at + corner[c]] * 3; for (let r = 0; r < 6; r++) e.s[r] += g.B[r * 24 + c * 3] * x[v] + g.B[r * 24 + c * 3 + 1] * x[v + 1] + g.B[r * 24 + c * 3 + 2] * x[v + 2] } eps.set(k, e); return e
  }
  const M = new Float64Array(16), Y = new Float64Array(24)
  for (let p = 0; p < nv; p++) {
    const key = V[p * 3] + ',' + V[p * 3 + 1] + ',' + V[p * 3 + 2], old = seen.get(key); if (old !== undefined) { for (let d = 0; d < 3; d++) U[p * 3 + d] = U[old * 3 + d]; for (let d = 0; d < 6; d++) Sg[p * 6 + d] = Sg[old * 6 + d]; continue } seen.set(key, p)
    const u = R.map((r, d) => clamp((r[0] * V[p * 3] + r[1] * V[p * 3 + 1] + r[2] * V[p * 3 + 2] - lo[d]) / H[d], 0, L.n[d])), c = u.map((q, d) => Math.min(L.n[d] - 1, Math.floor(q)))
    // stress: weighted straight-line fit
    M.fill(0); Y.fill(0); let got = 0, near = -1, nd = 1e9
    for (let reach = 1; reach < 4 && got < 1; reach++) for (let z = Math.max(0, c[2] - reach); z <= Math.min(nz - 1, c[2] + reach); z++) for (let j = Math.max(0, c[1] - reach); j <= Math.min(ny - 1, c[1] + reach); j++) for (let i = Math.max(0, c[0] - reach); i <= Math.min(nx - 1, c[0] + reach); i++) {
      const k = i + nx * (j + ny * z); if (kind[k] < 0) continue
      const e = strain(k), dx = e.g.c[0] - u[0], dy = e.g.c[1] - u[1], dz = e.g.c[2] - u[2], dd = dx * dx + dy * dy + dz * dz, w = e.g.w * e.g.w * Math.exp(-1.6 * dd); if (dd - e.g.w < nd) { nd = dd - e.g.w; near = k } if (w < 1e-7) continue
      got += w; const q = [1, dx, dy, dz]; for (let r = 0; r < 4; r++) { for (let s = r; s < 4; s++) M[r * 4 + s] += w * q[r] * q[s]; for (let s = 0; s < 6; s++) Y[r * 6 + s] += w * q[r] * e.s[s] }
    }
    if (near < 0) continue
    for (let r = 0; r < 4; r++) { for (let s = 0; s < r; s++) M[r * 4 + s] = M[s * 4 + r]; if (r) M[r * 5] += 0.004 * M[0] }
    for (let r = 3; r > 0; r--) { const pv = 1 / M[r * 5]; for (let a = 0; a < r; a++) { const f = M[a * 4 + r] * pv; if (!f) continue; for (let s = 0; s <= r; s++) M[a * 4 + s] -= f * M[r * 4 + s]; for (let s = 0; s < 6; s++) Y[a * 6 + s] -= f * Y[r * 6 + s] } }
    const e = [0, 1, 2, 3, 4, 5].map(s => Y[s] / M[0]), tr = l * (e[0] + e[1] + e[2]), A = [tr + 2 * m * e[0], tr + 2 * m * e[1], tr + 2 * m * e[2], m * e[3], m * e[4], m * e[5]] // xx yy zz xy yz zx
    const Q = [[A[0], A[3], A[5]], [A[3], A[1], A[4]], [A[5], A[4], A[2]]], turn = (a, d) => { let s = 0; for (let r = 0; r < 3; r++) for (let t = 0; t < 3; t++) s += R[r][a] * Q[r][t] * R[t][d]; return s }
    Sg.set([turn(0, 0), turn(1, 1), turn(2, 2), turn(0, 1), turn(1, 2), turn(2, 0)], p * 6)
    // movement: the shape functions of the brick the point is in
    const inside = kind[c[0] + nx * (c[1] + ny * c[2])] >= 0 ? c : [near % nx, ((near / nx) | 0) % ny, (near / nx / ny) | 0], f = u.map((q, d) => q - inside[d]), at = inside[0] + inside[1] * mx + inside[2] * mxy, D = [0, 0, 0]
    for (let o = 0; o < 8; o++) { const v = id[at + corner[o]] * 3, w = (o & 1 ? f[0] : 1 - f[0]) * (o >> 1 & 1 ? f[1] : 1 - f[1]) * (o >> 2 ? f[2] : 1 - f[2]); D[0] += w * x[v]; D[1] += w * x[v + 1]; D[2] += w * x[v + 2] }
    for (let d = 0; d < 3; d++) U[p * 3 + d] = R[0][d] * D[0] + R[1][d] * D[1] + R[2][d] * D[2]
  }
  return { displacement: U, tensor: Sg }
}
// Points too close to a support, or to a small pushed spot, to be judged: there the maths always shows a false spike.
export function near(S, V) {
  const { L, P } = S, { n, H } = L, a = Math.min(...H), mark = new Uint8Array(n[0] * n[1] * n[2]), ring = 1.5, add = t => { const lo = [0, 1, 2].map(d => clamp(Math.floor((t[d] - P.lo[d]) / H[d] - ring), 0, n[d] - 1)), hi = [0, 1, 2].map(d => clamp(Math.floor((t[d] - P.lo[d]) / H[d] + ring), 0, n[d] - 1)); for (let z = lo[2]; z <= hi[2]; z++) for (let y = lo[1]; y <= hi[1]; y++) for (let x = lo[0]; x <= hi[0]; x++) mark[x + n[0] * (y + n[1] * z)] = 1 }
  S.spots.forEach(add); for (const p of S.push) if (p.area < 60 * a * a || p.area < 0.05 * P.area) p.tiles.forEach(add)
  const out = new Uint8Array(V.length / 3); for (let p = 0; p < out.length; p++) { const c = P.R.map((r, d) => clamp(Math.floor((r[0] * V[p * 3] + r[1] * V[p * 3 + 1] + r[2] * V[p * 3 + 2] - P.lo[d]) / H[d]), 0, n[d] - 1)); out[p] = mark[c[0] + n[0] * (c[1] + n[1] * c[2])] }
  return out
}

// ---------- how fine ----------
// Nodes a grid of brick size h will have: volume plus half a layer on every surface.
export const nodesAt = (P, h) => P.volume / h ** 3 + P.area / 2 / h ** 2
export function sizeFor(P, nodes, most = 1.2e6) { let a = 1e-3, b = Math.max(...P.size) * 2; for (let i = 0; i < 60; i++) { const h = Math.sqrt(a * b); if (nodesAt(P, h) > nodes || P.size.reduce((s, q) => s * Math.max(1, q / h), 1) > most) a = h; else b = h } return b }
