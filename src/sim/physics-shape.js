// Turns drawn meshes into things the physics engine can collide and weigh. Pure maths on triangles, in mm.
import { buildTree, crossings, spans } from '../kernel/mesh.js'

const trees = new WeakMap()
export const treeOf = part => { let t = trees.get(part); if (!t) trees.set(part, t = buildTree(part)); return t }

// ---------- weight ----------
// First match wins. g/cm3 for the whole part, as bought.
const BOUGHT = [[/screw|\bnuts?\b|bolt|washer|bearing|magnet|steel|\brods?\b|shaft|\bpins?\b|spring/i, 7.8], [/brass|insert/i, 8.4], [/alumin|extrusion|heat ?sink/i, 2.7], [/motor|servo|stepper|pump/i, 2.8], [/batter|lipo|\bcell\b|18650/i, 2], [/horn|cable|wire|plastic/i, 1.2]]
const RUBBER = /tyre|tire|tread|rubber|silicone|tpu|o-?ring/i, GRIPPY = /\bgrip|foot|feet|\bpads?\b|finger|belt|track/i
export const isRubber = name => RUBBER.test(name)
export const gripOf = (name, moves) => RUBBER.test(name) ? 1.15 : moves && GRIPPY.test(name) ? .9 : .4
// Printed parts are a solid skin of about 0.9 mm with a quarter-full inside, like the filament estimate in checks.js.
export function densityOf(part, area) {
  if (part.kind === 'bought') return BOUGHT.find(([re]) => re.test(part.name))?.[1] ?? 2
  if (RUBBER.test(part.name)) return 1.2
  const V = Math.max(part.volume, 1e-6), skin = Math.min(V, area * .9); return 1.24 * (skin + (V - skin) * .25) / V
}
// Mass (g), centre (mm) and inertia tensor about that centre [xx,yy,zz,xy,xz,yz] (g mm2) of a closed mesh.
export function weigh(part) {
  const { v, i: ix } = part; let vol = 0, area = 0; const c = [0, 0, 0], m = [0, 0, 0, 0, 0, 0]
  const o = part.box.min.map((q, k) => (q + part.box.max[k]) / 2) // near the part, so rounding stays small
  for (let t = 0; t < ix.length; t += 3) {
    const p = [0, 1, 2].map(k => { const a = ix[t + k] * 3; return [v[a] - o[0], v[a + 1] - o[1], v[a + 2] - o[2]] }), [a, b, d] = p
    const nx = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]), ny = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]), nz = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])
    area += Math.hypot(nx, ny, nz) / 2
    const w = (a[0] * nx + a[1] * ny + a[2] * nz) / 6; vol += w
    const s = [0, 1, 2].map(k => a[k] + b[k] + d[k]); for (let k = 0; k < 3; k++) c[k] += w * s[k] / 4
    const q = (j, k) => w / 20 * (s[j] * s[k] + a[j] * a[k] + b[j] * b[k] + d[j] * d[k])
    m[0] += q(0, 0); m[1] += q(1, 1); m[2] += q(2, 2); m[3] += q(0, 1); m[4] += q(0, 2); m[5] += q(1, 2)
  }
  if (!(vol > 1e-6)) { const s = part.box.size, V = Math.max(s[0] * s[1] * s[2] * .5, 1); return { mass: V * 1e-3, com: o, I: [s[1] ** 2 + s[2] ** 2, s[0] ** 2 + s[2] ** 2, s[0] ** 2 + s[1] ** 2, 0, 0, 0].map(q => q * V * 1e-3 / 12) } }
  const r = densityOf(part, area) * 1e-3, g = c.map(q => q / vol), M = vol * r
  const S = [m[0] - vol * g[0] ** 2, m[1] - vol * g[1] ** 2, m[2] - vol * g[2] ** 2, m[3] - vol * g[0] * g[1], m[4] - vol * g[0] * g[2], m[5] - vol * g[1] * g[2]].map(q => q * r)
  return { mass: M, com: g.map((q, k) => q + o[k]), I: [S[1] + S[2], S[0] + S[2], S[0] + S[1], -S[3], -S[4], -S[5]] }
}
export function weighAll(list) {
  const mass = list.reduce((s, q) => s + q.mass, 0), com = [0, 1, 2].map(k => list.reduce((s, q) => s + q.mass * q.com[k], 0) / mass), I = [0, 0, 0, 0, 0, 0]
  for (const q of list) { const [x, y, z] = q.com.map((c, k) => c - com[k]); [y * y + z * z, x * x + z * z, x * x + y * y, -x * y, -x * z, -y * z].forEach((d, k) => { I[k] += q.I[k] + q.mass * d }) }
  return { mass, com, I }
}
// Symmetric 3x3 to principal values and the matching rotation (Jacobi). Rows of the result's `m` are column-major 3x3.
export function principal([xx, yy, zz, xy, xz, yz]) {
  const a = [[xx, xy, xz], [xy, yy, yz], [xz, yz, zz]], v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  for (let n = 0; n < 24; n++) {
    let p = 0, q = 1; for (const [i, j] of [[0, 2], [1, 2]]) if (Math.abs(a[i][j]) > Math.abs(a[p][q])) { p = i; q = j }
    if (Math.abs(a[p][q]) < 1e-12 * (Math.abs(a[0][0]) + Math.abs(a[1][1]) + Math.abs(a[2][2]))) break
    const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c
    for (let k = 0; k < 3; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = c * x - s * y; a[k][q] = s * x + c * y }
    for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = c * x - s * y; a[q][k] = s * x + c * y }
    for (let k = 0; k < 3; k++) { const x = v[k][p], y = v[k][q]; v[k][p] = c * x - s * y; v[k][q] = s * x + c * y }
  }
  const [x, y] = [0, 1].map(k => [v[0][k], v[1][k], v[2][k]]), z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]
  return { I: [a[0][0], a[1][1], a[2][2]], m: [...x, ...y, ...z] }
}

// ---------- round parts ----------
// If a part is round about the axis (wheel, knob, gear), returns cylinders [{r, from, to}] along it, else null.
const rounds = new WeakMap()
export function roundParts(part, axis, at) {
  let m = rounds.get(part); if (!m) rounds.set(part, m = new Map()); const k = [...axis, ...at].join(); if (!m.has(k)) m.set(k, findRound(part, axis, at)); return m.get(k)
}
function findRound(part, axis, at) {
  const tree = treeOf(part), d = Math.hypot(...axis), u = axis.map(q => q / d), h = Math.abs(u[2]) < .9 ? [0, 0, 1] : [1, 0, 0]
  let e = [u[1] * h[2] - u[2] * h[1], u[2] * h[0] - u[0] * h[2], u[0] * h[1] - u[1] * h[0]]; const l = Math.hypot(...e); e = e.map(q => q / l)
  const f = [u[1] * e[2] - u[2] * e[1], u[2] * e[0] - u[0] * e[2], u[0] * e[1] - u[1] * e[0]], { v } = part, cuts = new Set(), rim = []; let far = 0
  for (let i = 0; i < v.length; i += 3) { const p = [v[i] - at[0], v[i + 1] - at[1], v[i + 2] - at[2]], z = p[0] * u[0] + p[1] * u[1] + p[2] * u[2]; cuts.add(Math.round(z * 20) / 20); const r = Math.hypot(p[0] - z * u[0], p[1] - z * u[1], p[2] - z * u[2]); rim.push([z, r]); far = Math.max(far, r) }
  const zs = [...cuts].sort((a, b) => a - b), out = [], N = 20
  if (zs.length > 24) { const lo = zs[0], hi = zs.at(-1), keep = zs.filter((z, i) => !i || i === zs.length - 1 || Math.round((z - lo) / (hi - lo) * 16) !== Math.round((zs[i - 1] - lo) / (hi - lo) * 16)); zs.length = 0; zs.push(...keep) }
  let flat = 0, all = 0
  for (let k = 0; k + 1 < zs.length; k++) {
    const z = (zs[k] + zs[k + 1]) / 2, w = zs[k + 1] - zs[k]; if (w < .1) continue
    let hi = 0, lo = Infinity
    for (let j = 0; j < N; j++) {
      const a = (j + .37) / N * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a), dir = [0, 1, 2].map(q => e[q] * c + f[q] * s), o = [0, 1, 2].map(q => at[q] + u[q] * z + dir[q] * far * 1.1)
      const x = crossings(tree, ...o, -dir[0], -dir[1], -dir[2], far * 1.1), r = x.length ? far * 1.1 - x[0][0] : 0; if (r > hi) hi = r; if (r < lo) lo = r
    }
    if (!hi) continue
    all += w * hi * hi; if (lo < hi * .66) flat += w * hi * hi
    const q = out.at(-1); if (q && Math.abs(q.to - zs[k]) < .2 && Math.abs(q.r - hi) < .05 * q.r + .15) { q.to = zs[k + 1]; q.r = Math.max(q.r, hi) } else out.push({ r: hi, from: zs[k], to: zs[k + 1] })
  }
  if (!out.length || flat > all * .12) return null
  for (const q of out) for (const [z, r] of rim) if (z > q.from + .02 && z < q.to - .02 || (r < q.r * 1.12 && z > q.from - .02 && z < q.to + .02)) q.r = Math.max(q.r, r) // rays can miss the tips of treads and teeth
  out.sort((a, b) => (b.to - b.from) * b.r ** 2 - (a.to - a.from) * a.r ** 2)
  return out.slice(0, 4).map(q => ({ ...q, from: q.from, to: q.to }))
}
// Rapier's cylinders stand along Y: a rotation (quaternion) that turns Y to `axis`.
export const fromY = ([x, y, z]) => { const d = Math.hypot(x, y, z); if (y / d < -.99999) return { x: 1, y: 0, z: 0, w: 0 }; const q = [z / d, 0, -x / d, 1 + y / d], n = Math.hypot(...q); return { x: q[0] / n, y: 0, z: q[2] / n, w: q[3] / n } }

// ---------- everything else: a few exact convex pieces ----------
// CAD parts are mostly flat faces, so cutting along those faces gives pieces that match the real surface: jaws, slots and
// walls stay where they were drawn. hullVolume(points) comes from the physics engine.
const clip = (polys, a, at, side) => { // keep the part of each polygon where side * (x[a] - at) <= 0
  const out = []
  for (const p of polys) {
    let inn = 0; for (const q of p) if (side * (q[a] - at) <= 1e-7) inn++
    if (!inn) continue
    if (inn === p.length) { // a face lying in the cut belongs only to the side its material is on
      if (p.every(q => Math.abs(q[a] - at) < 1e-3)) { const b = (a + 1) % 3, c = (a + 2) % 3; let n = 0; for (let i = 0; i < p.length; i++) { const s = p[i], e = p[(i + 1) % p.length]; n += s[b] * e[c] - s[c] * e[b] } if (n * side < 0) continue }
      out.push(p); continue
    }
    const r = []; for (let i = 0; i < p.length; i++) { const s = p[i], e = p[(i + 1) % p.length], ds = side * (s[a] - at), de = side * (e[a] - at); if (ds <= 1e-7) r.push(s); if ((ds < -1e-7 && de > 1e-7) || (ds > 1e-7 && de < -1e-7)) { const t = ds / (ds - de), m = [s[0] + (e[0] - s[0]) * t, s[1] + (e[1] - s[1]) * t, s[2] + (e[2] - s[2]) * t, 0]; m[a] = at; r.push(m) } }
    if (r.length > 2) out.push(r)
  }
  return out
}
const inside = (tree, p) => { const c = crossings(tree, p[0], p[1], p[2], .5773, .5774, .5775); return c.length % 2 === 1 }
const DIRS = (() => { const o = []; for (let i = 0; i < 90; i++) { const z = 1 - (2 * i + 1) / 90, r = Math.sqrt(1 - z * z), a = i * 2.399963; o.push([r * Math.cos(a), r * Math.sin(a), z]) } return o })()
// The four corners of the flat end of a point set.
const corners = (l, a, s) => { let m = -Infinity; for (const p of l) m = Math.max(m, s * p[a]); const f = l.filter(p => s * p[a] > m - .001), b = (a + 1) % 3, c = (a + 2) % 3; return [[1, .99], [-1, .98], [-.97, -1], [1, -.96]].map(([x, y]) => f.reduce((q, p) => p[b] * x + p[c] * y > q[b] * x + q[c] * y ? p : q)) }
const area = (f, a) => { // of the outline round some points on a flat end
  const b = (a + 1) % 3, c = (a + 2) % 3, l = [...f].sort((p, q) => p[b] - q[b] || p[c] - q[c]), half = l => { const h = []; for (const p of l) { while (h.length > 1 && (h.at(-1)[b] - h.at(-2)[b]) * (p[c] - h.at(-2)[c]) - (h.at(-1)[c] - h.at(-2)[c]) * (p[b] - h.at(-2)[b]) <= 0) h.pop(); h.push(p) } return h.slice(0, -1) }
  const h = [...half(l), ...half(l.reverse())]; return h.reduce((s, p, i) => { const q = h[(i + 1) % h.length]; return s + p[b] * q[c] - p[c] * q[b] }, 0) / 2
}
// What the engine gets. It only looks at four corners of a face, so flat ends that are nearly four-sided are cut down to
// their outermost corners, or things would balance on whichever four came first. Pieces that are nearly boxes become boxes.
function fit(p, vol) {
  const lo = [0, 1, 2].map(k => Math.min(...p.map(q => q[k]))), hi = [0, 1, 2].map(k => Math.max(...p.map(q => q[k]))), s = hi.map((v, k) => v - lo[k])
  if (vol > .93 * s[0] * s[1] * s[2]) return { size: s, mid: lo.map((v, k) => v + s[k] / 2) }
  for (let a = 0; a < 3; a++) for (const side of [-1, 1]) { const at = side > 0 ? hi[a] : lo[a], keep = new Set(corners(p, a, side)); if (keep.size > 2 && area([...keep], a) > .86 * area(p.filter(q => Math.abs(q[a] - at) < .001), a)) p = p.filter(q => Math.abs(q[a] - at) > .001 || keep.has(q)) }
  return { pts: p }
}
let stamp = 0 // p[3] says which pass last saw a point: neighbours share their corners
function thin(pts) { // same shape, fewer points
  // Ends that are flat but for a sliver of rounding become truly flat, so things stand on faces and not on slivers.
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], seen = new Set(), l = []
  const mark = ++stamp; pts = pts.filter(p => p[3] !== mark && (p[3] = mark))
  for (const p of pts) for (let a = 0; a < 3; a++) { if (p[a] < lo[a]) lo[a] = p[a]; if (p[a] > hi[a]) hi[a] = p[a] }
  const end = (v, a) => v > hi[a] - .04 ? hi[a] : v < lo[a] + .04 ? lo[a] : v
  for (const p of pts) { const x = end(p[0], 0), y = end(p[1], 1), z = end(p[2], 2), k = (Math.round((x - lo[0]) * 20) * 65536 + Math.round((y - lo[1]) * 20)) * 65536 + Math.round((z - lo[2]) * 20); if (!seen.has(k)) { seen.add(k); l.push([x, y, z]) } }
  if (l.length <= 90) return l
  const n = l.length, X = new Float64Array(n), Y = new Float64Array(n), Z = new Float64Array(n), keep = new Set(); for (let i = 0; i < n; i++) { X[i] = l[i][0]; Y[i] = l[i][1]; Z[i] = l[i][2] }
  for (const [x, y, z] of DIRS) { let b = 0, m = -Infinity; for (let i = 0; i < n; i++) { const q = X[i] * x + Y[i] * y + Z[i] * z; if (q > m) { m = q; b = i } } keep.add(l[b]) }
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) corners(l, a, s).forEach(p => keep.add(p))
  return [...keep]
}
export function convexPieces(part, hullVolume, max = 12) {
  const tree = treeOf(part), { v, i: ix } = part, polys = [], whole = Math.max(part.volume, 1)
  const pt = []; for (let a = 0; a < v.length; a += 3) pt.push([v[a], v[a + 1], v[a + 2], 0])
  for (let t = 0; t < ix.length; t += 3) polys.push([pt[ix[t]], pt[ix[t + 1]], pt[ix[t + 2]]])
  const make = (polys, lo, hi) => {
    const pts = polys.flat(); let solid = false
    for (let k = 0; k < 8; k++) { const c = [k & 1 ? hi[0] : lo[0], k & 2 ? hi[1] : lo[1], k & 4 ? hi[2] : lo[2]], q = c.map((x, a) => x + ((lo[a] + hi[a]) / 2 - x) * 2e-3); if (inside(tree, q)) { c.push(0); pts.push(c); solid = true } }
    if (!pts.length || (!solid && pts.length < 4)) return null
    const p = thin(pts), a = [0, 1, 2].map(k => Math.min(...p.map(q => q[k]))), b = [0, 1, 2].map(k => Math.max(...p.map(q => q[k])))
    if (b.some((q, k) => q - a[k] < .02)) return null
    return { polys, lo: a, hi: b, p, vol: hullVolume(p) }
  }
  // How much of the hull is really solid, from a grid of rays along the longest side.
  const fill = c => {
    if (c.gap !== undefined) return c.gap
    const s = c.hi.map((q, k) => q - c.lo[k]), a = s.indexOf(Math.max(...s)), b = (a + 1) % 3, d = (a + 2) % 3, N = 9, dir = [0, 0, 0]; dir[a] = 1; let len = 0
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const o = [0, 0, 0]; o[a] = part.box.min[a] - 1; o[b] = c.lo[b] + s[b] * (i + .5) / N; o[d] = c.lo[d] + s[d] * (j + .5) / N; for (const [f, t] of spans(tree, ...o, ...dir)) len += Math.max(0, Math.min(t + o[a], c.hi[a]) - Math.max(f + o[a], c.lo[a])) }
    return c.gap = c.vol - len * s[b] * s[d] / N / N
  }
  const first = make(polys, part.box.min, part.box.max); if (!first) return []
  const cells = [first], limit = Math.max(12, whole * .025)
  while (cells.length < max) {
    let w = null; for (const c of cells) if (!c.done && fill(c) > limit && (!w || c.gap > w.gap)) w = c
    if (!w) break
    const cuts = []
    for (let a = 0; a < 3; a++) {
      const at = new Map(), lo = w.lo[a], hi = w.hi[a], b = (a + 1) % 3, d = (a + 2) % 3
      for (const p of w.polys) { const x = p[0][a]; if (x < lo + .4 || x > hi - .4 || p.some(q => Math.abs(q[a] - x) > .01)) continue; let A = 0; for (let k = 2; k < p.length; k++) A += Math.abs((p[k - 1][b] - p[0][b]) * (p[k][d] - p[0][d]) - (p[k - 1][d] - p[0][d]) * (p[k][b] - p[0][b])) / 2; const k = Math.round(x * 50) / 50; at.set(k, (at.get(k) || 0) + A) }
      cuts.push(...[...at].sort((p, q) => q[1] - p[1]).slice(0, 3).map(q => [a, q[0]])); if (hi - lo > 4) cuts.push([a, (lo + hi) / 2])
    }
    let best = null, peel = null
    for (const [a, x] of cuts) {
      const h1 = [...w.hi], l2 = [...w.lo]; h1[a] = x; l2[a] = x
      const L = make(clip(w.polys, a, x, 1), w.lo, h1), R = make(clip(w.polys, a, x, -1), l2, w.hi), vol = (L?.vol || 0) + (R?.vol || 0)
      if (vol < (best?.vol ?? w.vol * .995)) best = { vol, L, R }
      // A hollow box gains nothing from one cut. Then take off a whole wall or floor and carry on.
      else if (L && R) { const q = L.vol < R.vol ? L : R; if (q.vol > (peel?.q.vol || limit) && fill(q) < q.vol * .3) peel = { q, L, R } }
    }
    best ??= peel
    if (!best) { w.done = true; continue }
    cells.splice(cells.indexOf(w), 1, ...[best.L, best.R].filter(Boolean))
  }
  return cells.map(c => fit(c.p, c.vol))
}
