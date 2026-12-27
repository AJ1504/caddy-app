// Which surface did they tap? Finds whole flat, round or curved faces on a triangle mesh, and a sensible first test for any part.
import { buildTree, crossings } from '../kernel/mesh.js'
const cache = new WeakMap(), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l) }
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

// Triangles joined by position (CAD meshes repeat corner points on every face), with areas, normals and neighbours.
export function topology(part) {
  let T = cache.get(part); if (T) return T
  const { v, i: ix } = part, nt = ix.length / 3, nv = v.length / 3, id = new Int32Array(nv), seen = new Map(); let m = 0
  let big = 0; for (let k = 0; k < v.length; k++) big = Math.max(big, Math.abs(v[k])); const q = 1 / Math.max(1e-4, big * 4e-6)
  for (let k = 0; k < nv; k++) { const s = Math.round(v[k * 3] * q) + ',' + Math.round(v[k * 3 + 1] * q) + ',' + Math.round(v[k * 3 + 2] * q); let g = seen.get(s); if (g === undefined) seen.set(s, g = m++); id[k] = g }
  const N = new Float64Array(nt * 3), A = new Float64Array(nt), C = new Float64Array(nt * 3), near = new Int32Array(nt * 3).fill(-1), edges = new Map(); let volume = 0, area = 0
  for (let t = 0; t < nt; t++) {
    const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3, ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2]
    const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx, l = Math.hypot(x, y, z)
    A[t] = l / 2; area += l / 2; if (l > 0) { N[t * 3] = x / l; N[t * 3 + 1] = y / l; N[t * 3 + 2] = z / l }
    for (let d = 0; d < 3; d++) C[t * 3 + d] = (v[a + d] + v[b + d] + v[c + d]) / 3
    volume += (v[a] * x + v[a + 1] * y + v[a + 2] * z) / 6
    for (let e = 0; e < 3; e++) { const p = id[ix[t * 3 + e]], r = id[ix[t * 3 + (e + 1) % 3]]; if (p === r) continue; const key = Math.min(p, r) * nv + Math.max(p, r), o = edges.get(key); if (o === undefined) edges.set(key, t * 3 + e); else if (o >= 0) { near[t * 3 + e] = (o / 3) | 0; near[o] = t; edges.set(key, -1) } }
  }
  T = { id, nt, N, A, C, near, volume, area }; cache.set(part, T); return T
}

// Smallest-spread direction of a set of normals: the axis of a round face.
function axisOf(M) {
  const a = [[M[0], M[1], M[2]], [M[1], M[3], M[4]], [M[2], M[4], M[5]]], V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  for (let s = 0; s < 24; s++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
    if (Math.abs(a[p][q]) < 1e-14) continue
    const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), n = t * c
    for (let k = 0; k < 3; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - n * y; a[k][q] = n * x + c * y }
    for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - n * y; a[q][k] = n * x + c * y }
    for (let k = 0; k < 3; k++) { const x = V[k][p], y = V[k][q]; V[k][p] = c * x - n * y; V[k][q] = n * x + c * y }
  }
  const e = [a[0][0], a[1][1], a[2][2]], k = e.indexOf(Math.min(...e)); return { axis: unit([V[0][k], V[1][k], V[2][k]]), values: e.sort((x, y) => x - y) }
}

// The whole face that a triangle belongs to.
export function faceOf(part, seed) {
  const T = topology(part), { N, A, C, near } = T, n0 = [N[seed * 3], N[seed * 3 + 1], N[seed * 3 + 2]], c0 = [C[seed * 3], C[seed * 3 + 1], C[seed * 3 + 2]], size = Math.max(...part.box.size)
  const grow = ok => { const got = new Uint8Array(T.nt), out = [seed]; got[seed] = 1; for (let h = 0; h < out.length; h++) for (let e = 0; e < 3; e++) { const t = near[out[h] * 3 + e]; if (t >= 0 && !got[t] && (A[t] < 1e-9 || ok(t, out[h]))) { got[t] = 1; out.push(t) } } return out }
  const nd = (a, b) => N[a * 3] * N[b * 3] + N[a * 3 + 1] * N[b * 3 + 1] + N[a * 3 + 2] * N[b * 3 + 2]
  const flat = grow(t => N[t * 3] * n0[0] + N[t * 3 + 1] * n0[1] + N[t * 3 + 2] * n0[2] > 0.9998 && Math.abs((C[t * 3] - c0[0]) * n0[0] + (C[t * 3 + 1] - c0[1]) * n0[1] + (C[t * 3 + 2] - c0[2]) * n0[2]) < 2e-4 * size + 0.01)
  let list = flat, type = 'flat', axis = null, radius = null, hollow = false, origin = null
  const smooth = t => { for (let e = 0; e < 3; e++) { const o = near[t * 3 + e]; if (o >= 0 && A[o] > 1e-9) { const d = nd(t, o); if (d < 0.9998 && d > 0.88) return true } } return false }
  let bent = 0; const areaF = flat.reduce((s, t) => s + A[t], 0); for (const t of flat) if (smooth(t)) bent += A[t]
  // One strip of a curved face is narrow and bends on into its neighbours. A real flat face is wide compared with the strips next to it.
  let side = 0; for (const t of flat) for (let e = 0; e < 3; e++) { const o = near[t * 3 + e]; if (o >= 0 && A[o] > 1e-9) { const d = nd(t, o); if (d < 0.9998 && d > 0.88) side = Math.max(side, A[o]) } }
  if (bent > 0.5 * areaF && areaF < side * 6 + 1e-9 && flat.length <= 8) {
    const bend = grow((t, from) => nd(t, from) > 0.88), M = [0, 0, 0, 0, 0, 0]
    const strip = grow((t, from) => nd(t, from) > 0.88 && Math.hypot(C[t * 3] - c0[0], C[t * 3 + 1] - c0[1], C[t * 3 + 2] - c0[2]) < size * 2 && bend.length > 0)
    for (const t of strip) { const x = N[t * 3], y = N[t * 3 + 1], z = N[t * 3 + 2], w = A[t]; M[0] += w * x * x; M[1] += w * x * y; M[2] += w * x * z; M[3] += w * y * y; M[4] += w * y * z; M[5] += w * z * z }
    list = strip; type = 'curved'
    // Try a cylinder through the first two neighbouring normals, then keep what fits it.
    let ax = null; for (const t of flat) { for (let e = 0; e < 3 && !ax; e++) { const o = near[t * 3 + e]; if (o >= 0 && A[o] > 1e-9) { const d = nd(t, o); if (d < 0.9998 && d > 0.88) ax = unit(cross([N[t * 3], N[t * 3 + 1], N[t * 3 + 2]], [N[o * 3], N[o * 3 + 1], N[o * 3 + 2]])) } } if (ax) break }
    if (ax) {
      const round = grow((t, from) => nd(t, from) > 0.88 && Math.abs(N[t * 3] * ax[0] + N[t * 3 + 1] * ax[1] + N[t * 3 + 2] * ax[2]) < 0.03), fit = circle(part, round, ax)
      if (fit && round.length >= 4 && fit.err < 0.03 * fit.r + 0.02) { list = round; type = 'round'; axis = ax; radius = fit.r; hollow = fit.hollow; origin = fit.at }
      else if (fit) { const r2 = grow((t, from) => nd(t, from) > 0.88 && nd(t, from) < 0.99999 && Math.abs(N[t * 3] * ax[0] + N[t * 3 + 1] * ax[1] + N[t * 3 + 2] * ax[2]) < 0.03), f2 = r2.length >= 4 && circle(part, r2, ax); if (f2 && f2.err < 0.03 * f2.r + 0.02) { list = r2; type = 'round'; axis = ax; radius = f2.r; hollow = f2.hollow; origin = f2.at } }
    }
  }
  let area = 0; const centre = [0, 0, 0], normal = [0, 0, 0], verts = new Set(); for (const t of list) { area += A[t]; for (let d = 0; d < 3; d++) { centre[d] += A[t] * C[t * 3 + d]; normal[d] += A[t] * N[t * 3 + d]; verts.add(part.i[t * 3 + d]) } }
  // a point really on the face, nearest its middle
  const mid = centre.map(c => c / (area || 1)); let best = Infinity, on = c0, onN = n0; for (const t of list) { const p = nearestOn(part, t, mid), d = Math.hypot(p[0] - mid[0], p[1] - mid[1], p[2] - mid[2]); if (d < best - 1e-9 && A[t] > 1e-9) { best = d; on = p; onN = [N[t * 3], N[t * 3 + 1], N[t * 3 + 2]] } }
  return { type, triangles: Uint32Array.from(list).sort(), vertices: Uint32Array.from(verts).sort(), area, centre: mid, point: on, normal: type === 'flat' ? n0 : onN, axis, radius, hollow, origin }
}
function circle(part, list, ax) {
  const p = Math.abs(ax[0]) < 0.8 ? unit(cross(ax, [1, 0, 0])) : unit(cross(ax, [0, 1, 0])), q = cross(ax, p), P = []; const T = topology(part)
  for (const t of list) for (let e = 0; e < 3; e++) { const k = part.i[t * 3 + e] * 3, a = [part.v[k], part.v[k + 1], part.v[k + 2]]; P.push([dot(a, p), dot(a, q)]) }
  let mx = 0, my = 0; for (const [x, y] of P) { mx += x; my += y } mx /= P.length; my /= P.length
  let uu = 0, uv = 0, vv = 0, a = 0, b = 0; for (const [x, y] of P) { const u = x - mx, v = y - my, z = u * u + v * v; uu += u * u; uv += u * v; vv += v * v; a += u * z; b += v * z }
  const det = uu * vv - uv * uv; if (Math.abs(det) < 1e-9 * (uu + vv) ** 2) return null
  const cx = (a * vv - b * uv) / det / 2, cy = (b * uu - a * uv) / det / 2, r = Math.sqrt(cx * cx + cy * cy + (uu + vv) / P.length); let err = 0; for (const [x, y] of P) err = Math.max(err, Math.abs(Math.hypot(x - mx - cx, y - my - cy) - r))
  const t = list[0], c = [T.C[t * 3], T.C[t * 3 + 1], T.C[t * 3 + 2]], out = (dot(c, p) - mx - cx) * dot([T.N[t * 3], T.N[t * 3 + 1], T.N[t * 3 + 2]], p) + (dot(c, q) - my - cy) * dot([T.N[t * 3], T.N[t * 3 + 1], T.N[t * 3 + 2]], q)
  const X = mx + cx, Y = my + cy; return { r, err, hollow: out < 0, at: [0, 1, 2].map(d => X * p[d] + Y * q[d]) }
}
function nearestOn({ v, i }, t, p) {
  const g = k => { const o = i[t * 3 + k] * 3; return [v[o], v[o + 1], v[o + 2]] }, a = g(0), b = g(1), c = g(2), sub = (x, y) => [x[0] - y[0], x[1] - y[1], x[2] - y[2]], mix = (x, d, s) => [x[0] + d[0] * s, x[1] + d[1] * s, x[2] + d[2] * s]
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap); if (d1 <= 0 && d2 <= 0) return a
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp); if (d3 >= 0 && d4 <= d3) return b
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) return mix(a, ab, d1 / (d1 - d3 || 1))
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp); if (d6 >= 0 && d5 <= d6) return c
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) return mix(a, ac, d2 / (d2 - d6 || 1))
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return mix(b, sub(c, b), (d4 - d3) / (d4 - d3 + d5 - d6 || 1))
  const s = 1 / (va + vb + vc); return mix(mix(a, ab, vb * s), ac, vc * s)
}
// Triangle nearest a tapped point, on the side that the normal shows.
export function triangleAt(part, point, normal) {
  const T = topology(part), { v, i } = part; let best = Infinity, pick = 0
  for (let t = 0; t < T.nt; t++) {
    if (T.A[t] < 1e-12) continue
    let far = 0; for (let d = 0; d < 3; d++) { const a = v[i[t * 3] * 3 + d], b = v[i[t * 3 + 1] * 3 + d], c = v[i[t * 3 + 2] * 3 + d], lo = Math.min(a, b, c), hi = Math.max(a, b, c), g = point[d] < lo ? lo - point[d] : point[d] > hi ? point[d] - hi : 0; far += g * g }
    if (far > best) continue
    const p = nearestOn(part, t, point); let d = (p[0] - point[0]) ** 2 + (p[1] - point[1]) ** 2 + (p[2] - point[2]) ** 2
    if (normal) d += (1 - (T.N[t * 3] * normal[0] + T.N[t * 3 + 1] * normal[1] + T.N[t * 3 + 2] * normal[2]) / (Math.hypot(...normal) || 1)) * 0.05 ** 2
    if (d < best) { best = d; pick = t }
  }
  return pick
}
export const patch = (part, point, normal) => faceOf(part, triangleAt(part, point, normal))

export function faces(part) {
  const T = topology(part), done = new Uint8Array(T.nt), out = []; if (T.faces) return T.faces
  for (const t of Array.from({ length: T.nt }, (_, t) => t).sort((a, b) => T.A[b] - T.A[a])) { if (done[t] || T.A[t] < 1e-9) continue; const f = faceOf(part, t); done[t] = 1; for (const q of f.triangles) done[q] = 1; if (f.area > 0.002 * T.area) out.push(f); if (out.length >= 160) break }
  return T.faces = out.sort((a, b) => b.area - a.area)
}

// Where would this part be held and pushed? Clamp jaws first, then screw holes, then the face it stands on.
export function suggest(part, { newtons = 10 } = {}) {
  const T = topology(part), all = faces(part), flats = all.filter(f => f.type === 'flat'), { min, max, size } = part.box, L = Math.max(...size), tree = buildTree(part)
  const clear = (p, d) => !crossings(tree, ...p, ...d).length
  let held = null, how = ''
  for (const a of flats) { // jaws: two flats that face each other across an opening which is open on three sides
    if (held) break
    for (const b of flats) {
      if (dot(a.normal, b.normal) > -0.99 || a.area < 0.01 * T.area || b.area < 0.01 * T.area) continue
      const d = a.centre.map((c, i) => b.centre[i] - c), gap = dot(d, a.normal), off = Math.hypot(...d.map((q, i) => q - gap * a.normal[i])); if (gap < 0.08 * L || gap > 0.7 * L || off > 0.35 * Math.sqrt(Math.min(a.area, b.area)) || Math.min(a.area, b.area) < 0.3 * Math.max(a.area, b.area)) continue
      const m = a.centre.map((c, i) => c + d[i] / 2), u = unit(cross(a.normal, Math.abs(a.normal[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0])), w = cross(a.normal, u), j = m.map((q, i) => q + (u[i] + w[i]) * 0.0137)
      if (crossings(tree, ...j, ...a.normal, gap / 2 - 0.05).length || [u, u.map(q => -q), w, w.map(q => -q)].filter(r => clear(j, r)).length !== 3) continue
      held = [a, b]; how = 'Held between its jaws'; break
    }
  }
  if (!held) { // screw holes: two or more small round holes the same size, pointing the same way
    const holes = all.filter(f => f.type === 'round' && f.hollow && f.radius >= 0.7 && f.radius <= 4.5 && f.area < 0.06 * T.area && f.area > 3 * f.radius); let best = []
    for (const h of holes) { const same = holes.filter(o => Math.abs(o.radius - h.radius) < 0.15 && Math.abs(dot(o.axis, h.axis)) > 0.99); if (same.length > best.length) best = same }
    if (best.length >= 2 && best.length <= 8) { held = best; how = `Held at its ${best.length} matching holes` }
  }
  if (!held) { const down = flats.filter(f => f.normal[2] < -0.99 && f.centre[2] < min[2] + 0.05 * size[2] + 0.1).sort((a, b) => b.area - a.area)[0]; if (down && down.area > 0.02 * size[0] * size[1]) {
    // Lying flat: held under one end and pushed at the other says far more than squashing it against the table.
    const a = size[0] >= size[1] ? 0 : 1, b = 1 - a
    if (size[2] < 0.35 * size[a]) {
      const end = (list, at, z) => { const p = [0, 0, z]; p[a] = at; p[b] = (min[b] + max[b]) / 2; let best = null, far = Infinity; for (const f of list) for (const t of f.triangles) { if (T.A[t] < 1e-9) continue; const q = nearestOn(part, t, p), d = Math.hypot(q[0] - p[0], q[1] - p[1], (q[2] - p[2]) * 0.3); if (d < far) { far = d; best = { point: q, normal: f.normal, face: f } } } return best }
      const hold = end([down], min[a] + 0.1 * size[a], min[2]), push = end(all.filter(f => f.normal[2] > 0.95 && f.type === 'flat'), max[a] - 0.1 * size[a], max[2])
      if (hold && push && push.point[a] - hold.point[a] > 0.5 * size[a]) { delete hold.face; delete push.face; return { fixed: [{ ...hold, radius: 0.2 * size[a] }], loads: [{ ...push, radius: 0.08 * size[a], force: [0, 0, -newtons] }], how: 'Held under one end', note: `Held under one end, pushed down at the other with ${newtons} N, about the weight of ${Math.round(newtons / 0.98) / 10} kg.` } }
    }
    held = [down]; how = 'Held on the face it stands on'
  } }
  if (!held && flats.length && flats[0].area > 0.02 * T.area) { held = [flats[0]]; how = 'Held on its biggest flat face' }
  if (!held) { held = [all[0] || faceOf(part, 0)]; how = 'Held on its biggest face' }
  const hc = [0, 1, 2].map(d => held.reduce((s, f) => s + f.centre[d], 0) / held.length), heldT = new Set(held.flatMap(f => [...f.triangles]))
  let pick = null, top = -1
  for (const f of all) {
    if (f.triangles.some(t => heldT.has(t))) continue
    const lever = Math.hypot(...f.centre.map((c, i) => c - hc[i])) / L, up = f.normal[2] > 0.7 ? 1.6 : f.normal[2] < -0.7 ? 0.5 : 1, s = lever * up * Math.min(1, Math.sqrt(f.area / (0.01 * T.area))) * (f.hollow ? 0.4 : 1); if (s > top) { top = s; pick = f }
  }
  pick ??= held[0]
  const n = pick.normal, dir = n[2] > 0.3 || Math.abs(n[2]) < 0.3 && size[2] < 0.6 * Math.max(size[0], size[1]) ? [0, 0, -1] : n.map(q => -q), kg = Math.round(newtons / 0.98) / 10
  const load = { point: pick.point, normal: pick.normal, face: pick, force: dir.map(q => q * newtons + 0) }
  return { fixed: held.map(f => ({ point: f.point, normal: f.normal, face: f })), loads: [load], how, note: `${how}, pushed ${dir[2] < -0.9 ? 'down' : 'inwards'} at the far end with ${newtons} N, about the weight of ${kg} kg.` }
}
