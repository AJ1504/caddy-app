// Fast questions about triangle meshes: a bounding-volume tree, and every place a ray crosses a surface. Pure JS.
export function buildTree(part) {
  const { v, i: ix } = part, n = ix.length / 3, tb = new Float32Array(n * 6), ord = new Uint32Array(n), mid = new Float32Array(n * 3)
  for (let t = 0; t < n; t++) {
    ord[t] = t
    for (let a = 0; a < 3; a++) {
      const p = v[ix[t * 3] * 3 + a], q = v[ix[t * 3 + 1] * 3 + a], r = v[ix[t * 3 + 2] * 3 + a], lo = Math.min(p, q, r), hi = Math.max(p, q, r)
      tb[t * 6 + a] = lo; tb[t * 6 + 3 + a] = hi; mid[t * 3 + a] = (lo + hi) / 2
    }
  }
  const nb = [], nl = [], nr = [] // boxes, left child or first triangle, right child or -count
  const make = (s, e) => {
    const id = nl.length; nl.push(0); nr.push(0); const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
    for (let k = s; k < e; k++) { const t = ord[k] * 6; for (let a = 0; a < 3; a++) { if (tb[t + a] < b[a]) b[a] = tb[t + a]; if (tb[t + 3 + a] > b[3 + a]) b[3 + a] = tb[t + 3 + a] } }
    nb.push(...b)
    if (e - s <= 6) { nl[id] = s; nr[id] = s - e; return id }
    const d = [b[3] - b[0], b[4] - b[1], b[5] - b[2]], a = d[0] >= d[1] && d[0] >= d[2] ? 0 : d[1] >= d[2] ? 1 : 2, m = (s + e) >> 1
    let l = s, h = e - 1 // quickselect on triangle centres
    while (l < h) { const pv = mid[ord[(l + h) >> 1] * 3 + a]; let i = l, j = h; while (i <= j) { while (mid[ord[i] * 3 + a] < pv) i++; while (mid[ord[j] * 3 + a] > pv) j--; if (i <= j) { const t = ord[i]; ord[i] = ord[j]; ord[j] = t; i++; j-- } } if (m <= j) h = j; else if (m >= i) l = i; else break }
    const L = make(s, m), R = make(m, e); nl[id] = L; nr[id] = R; return id
  }
  if (n) make(0, n)
  return { v, ix, ord, nb: Float32Array.from(nb), nl: Int32Array.from(nl), nr: Int32Array.from(nr), box: n ? [nb.slice(0, 3), nb.slice(3, 6)] : [[0, 0, 0], [0, 0, 0]] }
}

const stack = new Int32Array(128)
// Distances along the ray where it goes into (dir<0) or out of (dir>0) the solid. Returns a flat sorted list [t, side, t, side...].
export function crossings(tree, ox, oy, oz, dx, dy, dz, max = Infinity) {
  const { v, ix, ord, nb, nl, nr } = tree, out = []; if (!nl.length) return out
  const ix_ = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12); let sp = 0; stack[sp++] = 0
  while (sp) {
    const id = stack[--sp], b = id * 6
    let t1 = (nb[b] - ox) * ix_, t2 = (nb[b + 3] - ox) * ix_, lo = Math.min(t1, t2), hi = Math.max(t1, t2)
    t1 = (nb[b + 1] - oy) * iy; t2 = (nb[b + 4] - oy) * iy; lo = Math.max(lo, Math.min(t1, t2)); hi = Math.min(hi, Math.max(t1, t2))
    t1 = (nb[b + 2] - oz) * iz; t2 = (nb[b + 5] - oz) * iz; lo = Math.max(lo, Math.min(t1, t2)); hi = Math.min(hi, Math.max(t1, t2))
    if (hi < Math.max(lo, 0) - 1e-6 || lo > max) continue
    if (nr[id] >= 0) { stack[sp++] = nl[id]; stack[sp++] = nr[id]; continue }
    for (let k = nl[id], e = k - nr[id]; k < e; k++) {
      const t = ord[k] * 3, a = ix[t] * 3, p = ix[t + 1] * 3, q = ix[t + 2] * 3
      const ax = v[a], ay = v[a + 1], az = v[a + 2], e1x = v[p] - ax, e1y = v[p + 1] - ay, e1z = v[p + 2] - az, e2x = v[q] - ax, e2y = v[q + 1] - ay, e2z = v[q + 2] - az
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz
      if (Math.abs(det) < 1e-10) continue
      const sx = ox - ax, sy = oy - ay, sz = oz - az, u = (sx * px + sy * py + sz * pz) / det; if (u < 0 || u > 1) continue
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, w = (dx * qx + dy * qy + dz * qz) / det; if (w < 0 || u + w > 1) continue
      const d = (e2x * qx + e2y * qy + e2z * qz) / det; if (d > 1e-7 && d <= max) out.push([d, det > 0 ? -1 : 1])
    }
  }
  return out.sort((a, b) => a[0] - b[0])
}
// Solid stretches [from, to] along a ray that starts outside the mesh.
export function spans(tree, ...ray) {
  const c = crossings(tree, ...ray), o = []; let depth = 0, from = 0
  for (const [t, side] of c) { const was = depth; depth -= side; if (was <= 0 && depth > 0) from = t; else if (was > 0 && depth <= 0 && t - from > 1e-6) o.push([from, t]) }
  return o
}
// Do two meshes share more space than touching faces and curve rounding can explain? Rays along all three axes, off-grid.
export function probeOverlap(A, B, { depth = 0.03, cells = 26 } = {}) {
  const lo = [0, 1, 2].map(i => Math.max(A.box[0][i], B.box[0][i])), hi = [0, 1, 2].map(i => Math.min(A.box[1][i], B.box[1][i]))
  if (lo.some((v, i) => hi[i] - v < 0.02)) return 0
  let worst = 0
  for (let a = 0; a < 3; a++) {
    const p = (a + 1) % 3, q = (a + 2) % 3, sp = hi[p] - lo[p], sq = hi[q] - lo[q], step = Math.max(0.25, Math.max(sp, sq) / cells), np = Math.max(3, Math.ceil(sp / step)), nq = Math.max(3, Math.ceil(sq / step))
    const start = Math.min(A.box[0][a], B.box[0][a]) - 1, d = [0, 0, 0]; d[a] = 1
    for (let i = 0; i < np; i++) for (let j = 0; j < nq; j++) {
      const o = [0, 0, 0]; o[a] = start; o[p] = lo[p] + sp * (i + 0.5 + 0.17 * Math.sin(j * 5.1 + i)) / np; o[q] = lo[q] + sq * (j + 0.5 + 0.17 * Math.sin(i * 3.7 + j)) / nq
      const x = spans(A, ...o, ...d); if (!x.length) continue
      const y = spans(B, ...o, ...d); if (!y.length) continue
      for (const m of x) for (const n of y) { const w = Math.min(m[1], n[1]) - Math.max(m[0], n[0]); if (w > worst) worst = w }
      if (worst > depth) return worst
    }
  }
  return worst > depth ? worst : 0
}
