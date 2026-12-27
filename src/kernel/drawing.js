// Turns solids into engineering drawing views: true hidden-line removal by OpenCascade, tidied into lines, arcs and curves,
// plus the holes, round bosses and flat levels worth dimensioning. All numbers are mm in the view's own flat axes.
import * as R from 'replicad'
import { meshPart } from './core.js'
import { buildTree, crossings } from './mesh.js'

// Third angle: each view is what you see looking along -dir, with x to the right.
export const VIEWS = { front: { dir: [0, -1, 0], x: [1, 0, 0] }, top: { dir: [0, 0, 1], x: [1, 0, 0] }, right: { dir: [1, 0, 0], x: [0, 1, 0] }, iso: { dir: [1, -1, 1], x: [1, 1, 0] } }
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = a => { const l = Math.hypot(...a); return a.map(q => q / l) }
for (const v of Object.values(VIEWS)) { v.dir = unit(v.dir); v.x = unit(v.x); v.y = cross(v.dir, v.x) }
export const flatten = (view, p) => { const v = VIEWS[view]; return [dot(p, v.x), dot(p, v.y), dot(p, v.dir)] }

const TAU = 2 * Math.PI, r3 = v => Math.round(v * 1e4) / 1e4 + 0
// ---------- edges to plain 2D pieces ----------
function circleThrough(a, b, c) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])); if (Math.abs(d) < 1e-9) return null
  const q = p => p[0] * p[0] + p[1] * p[1], x = (q(a) * (b[1] - c[1]) + q(b) * (c[1] - a[1]) + q(c) * (a[1] - b[1])) / d, y = (q(a) * (c[0] - b[0]) + q(b) * (a[0] - c[0]) + q(c) * (b[0] - a[0])) / d
  return [x, y, Math.hypot(a[0] - x, a[1] - y)]
}
function piece(pts) { // {l:[x,y,x,y]} | {a:[cx,cy,r,from,to]} (radians, anticlockwise) | {p:[x,y,...]}
  const A = pts[0], B = pts.at(-1), n = pts.length, dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy)
  if (L > 1e-3 && pts.every(p => Math.abs((p[0] - A[0]) * dy - (p[1] - A[1]) * dx) / L < 4e-3)) { // straight, though it may run past its ends (a disc seen edge on)
    const t = pts.map(p => ((p[0] - A[0]) * dx + (p[1] - A[1]) * dy) / L / L), a = Math.min(...t), b = Math.max(...t); return { l: [A[0] + dx * a, A[1] + dy * a, A[0] + dx * b, A[1] + dy * b] }
  }
  if (n < 5) return L > 1e-3 ? { l: [...A, ...B] } : null
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys); if (Math.max(w, h) < 2e-3) return null
  if (L <= 1e-3 && Math.min(w, h) < 4e-3) return { l: w > h ? [Math.min(...xs), A[1], Math.max(...xs), A[1]] : [A[0], Math.min(...ys), A[0], Math.max(...ys)] }
  const shut = L < 1e-3, c = circleThrough(pts[0], pts[shut ? Math.round(n / 3) : n >> 1], pts[shut ? Math.round(2 * n / 3) : n - 1])
  if (c && c[2] < 1e4 && pts.every(p => Math.abs(Math.hypot(p[0] - c[0], p[1] - c[1]) - c[2]) < 6e-3)) {
    if (shut) return { a: [...c, 0, TAU] }
    const g = p => Math.atan2(p[1] - c[1], p[0] - c[0]), m = pts[n >> 1]; let a = g(A), b = g(B), k = g(m)
    const up = (v, from) => { while (v < from - 1e-9) v += TAU; while (v >= from + TAU) v -= TAU; return v }
    if (up(k, a) > up(b, a)) [a, b] = [b, a]
    return { a: [...c, a, up(b, a)] }
  }
  return { p: pts.flat() }
}
function* edgesOf(shape) {
  if (shape.IsNull()) return shape.delete()
  const oc = R.getOC(), all = R.cast(shape), list = all.edges; all.delete(); shape.delete()
  for (const e of list) {
    oc.BRepLib.BuildCurves3d(e.wrapped); let c = null
    try {
      c = new oc.BRepAdaptor_Curve(e.wrapped); const a = c.FirstParameter(), b = c.LastParameter(), n = c.GetType() === oc.GeomAbs_CurveType.GeomAbs_Line ? 2 : 25, pts = []
      for (let i = 0; i < n; i++) { const p = c.Value(a + (b - a) * i / (n - 1)); pts.push([p.X(), p.Y()]); p.delete() }
      const q = piece(pts); if (q) yield q
    } catch { /* an edge without a usable curve adds nothing */ } finally { c?.delete(); e.delete() }
  }
}
// Joins overlapping pieces and takes away what is already drawn by an earlier list, so nothing is drawn twice.
function tidy(lists) {
  const lines = new Map(), arcs = new Map(), out = lists.map(() => ({ lines: [], arcs: [], curves: [] }))
  const spot = (map, k, q) => { const r = k.map((v, i) => Math.round(v / q[i])); for (const da of [0, 1, -1]) for (const db of [0, 1, -1]) for (const dc of k.length > 2 ? [0, 1, -1] : [0]) { const g = map.get([r[0] + da, r[1] + db, (r[2] || 0) + dc].join()); if (g && k.every((v, i) => Math.abs(v - g.k[i]) < q[i])) return g } const g = { k, at: lists.map(() => []) }; map.set([r[0], r[1], r[2] || 0].join(), g); return g }
  lists.forEach((list, n) => {
    for (const q of list) {
      if (q.p) { out[n].curves.push(q.p.map(r3)); continue }
      if (q.l) { let [x0, y0, x1, y1] = q.l; if (x0 > x1 + 1e-6 || (Math.abs(x0 - x1) <= 1e-6 && y0 > y1)) [x0, y0, x1, y1] = [x1, y1, x0, y0]; let g = Math.atan2(y1 - y0, x1 - x0); if (g < -Math.PI / 2 + 1e-4) g += Math.PI
        const s = spot(lines, [g, x0 * -Math.sin(g) + y0 * Math.cos(g)], [1e-3, 0.012]), c = Math.cos(s.k[0]), d = Math.sin(s.k[0]), t = [x0 * c + y0 * d, x1 * c + y1 * d].sort((a, b) => a - b); s.at[n].push(t) }
      else { const [x, y, r, a, b] = q.a, s = spot(arcs, [x, y, r], [0.012, 0.012, 0.012]); if (b - a > TAU - 1e-3) s.at[n].push([0, TAU]); else { const f = ((a % TAU) + TAU) % TAU, t = f + b - a; if (t > TAU + 1e-9) s.at[n].push([f, TAU], [0, t - TAU]); else s.at[n].push([f, t]) } }
    }
  })
  const union = (l, e) => { l.sort((a, b) => a[0] - b[0]); const o = []; for (const [a, b] of l) { const z = o.at(-1); if (z && a <= z[1] + e) z[1] = Math.max(z[1], b); else o.push([a, b]) } return o }
  const minus = (l, m, e) => { for (const [a, b] of m) l = l.flatMap(([p, q]) => b <= p + e || a >= q - e ? [[p, q]] : [[p, a], [b, q]].filter(([x, y]) => y - x > e)); return l }
  for (const g of lines.values()) { const [an, d] = g.k, c = Math.cos(an), s = Math.sin(an); let had = []; g.at.forEach((l, n) => { const u = union(l, 5e-3), k = minus(u, had, 0.02); had = union([...had, ...u.map(q => [...q])], 5e-3); for (const [a, b] of k) if (b - a > 5e-3) out[n].lines.push(r3(a * c - d * s), r3(a * s + d * c), r3(b * c - d * s), r3(b * s + d * c)) }) }
  for (const g of arcs.values()) {
    const [x, y, r] = g.k; let had = []
    g.at.forEach((l, n) => { const e = 5e-3 / Math.max(r, 0.05), u = union(l, e); let k = minus(u, had, 0.02 / Math.max(r, 0.05)); had = union([...had, ...u.map(q => [...q])], e)
      if (k.length > 1 && k[0][0] < 1e-6 && k.at(-1)[1] > TAU - 1e-6) k = [[k.at(-1)[0], k[0][1] + TAU], ...k.slice(1, -1)] // joins up across 3 o'clock
      for (const [a, b] of k) out[n].arcs.push([x, y, r, a, b].map(r3)) })
  }
  return out
}
// Where a round face meets itself there is an edge in the maths but nothing to see on the real part.
function seams(all) {
  const oc = R.getOC(), out = []
  for (const f of all.faces) { for (const e of f.edges) { try { if (oc.BRep_Tool.IsClosed(e.wrapped, f.wrapped)) { const c = new oc.BRepAdaptor_Curve(e.wrapped), a = c.FirstParameter(), b = c.LastParameter(), pts = []; for (let i = 0; i < 25; i++) { const p = c.Value(a + (b - a) * i / 24); pts.push([p.X(), p.Y(), p.Z()]); p.delete() } c.delete(); const N = [2, 12, 22].map(i => { const n = f.normalAt(pts[i]), q = [n.x, n.y, n.z]; n.delete(); return q }); out.push({ pts, N }) } } catch { /* no curve, no seam */ } e.delete() } f.delete() }
  return out
}
function project(shape, view, hidden, seam) {
  const oc = R.getOC(), keep = []; const r = o => (keep.push(o), o), v = VIEWS[view], cam = new R.ProjectionCamera([0, 0, 0], v.dir, v.x)
  try {
    const h = r(new oc.HLRBRep_Algo()); h.Add(shape.wrapped, 0); h.Projector(r(new oc.HLRAlgo_Projector(cam.wrapped))); h.Update(); h.Hide()
    const s = r(new oc.HLRBRep_HLRToShape(h)), get = l => l.flatMap(n => [...edgesOf(s[n]())])
    const drop = seam.filter(l => l.N.some(n => Math.abs(dot(n, v.dir)) > 0.01)).map(l => piece(l.pts.map(p => flatten(view, p)))).filter(q => q && !q.p)
    // A piece is a seam only if it lies wholly on one: a real edge along the same line is usually longer
    const on = (x, y, [x0, y0, x1, y1]) => { const l = Math.hypot(x1 - x0, y1 - y0), t = ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / l; return t > -0.01 && t < l + 0.01 && Math.abs((x - x0) * (y1 - y0) - (y - y0) * (x1 - x0)) / l < 0.01 }
    const plain = l => l.filter(q => !drop.some(d => q.l && d.l ? on(q.l[0], q.l[1], d.l) && on(q.l[2], q.l[3], d.l) : q.a && d.a && [0, 1, 2].every(i => Math.abs(q.a[i] - d.a[i]) < 0.01) && [0, TAU, -TAU].some(k => q.a[3] + k > d.a[3] - 0.01 && q.a[4] + k < d.a[4] + 0.01)))
    const [a, b, c] = tidy([[...get(['OutLineVCompound']), ...plain(get(['VCompound']))], get(['Rg1LineVCompound']), hidden ? plain(get(['HCompound', 'OutLineHCompound'])) : []])
    return { visible: a, smooth: b, hidden: c }
  } finally { keep.forEach(o => { try { o.delete() } catch { /* gone */ } }); cam.delete() }
}
// If hidden-line removal fails on an odd shape, the outline edges still make a readable view.
function rough(meshes, view) {
  const l = []; for (const m of meshes) for (let i = 0; i < m.e.length; i += 6) l.push({ l: [...flatten(view, m.e.subarray(i, i + 3)).slice(0, 2), ...flatten(view, m.e.subarray(i + 3, i + 6)).slice(0, 2)] })
  const [a] = tidy([l]), none = { lines: [], arcs: [], curves: [] }; return { visible: a, smooth: none, hidden: none, approx: true }
}
const boxFlat = (meshes, view) => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (const m of meshes) for (let i = 0; i < m.v.length; i += 3) { const [x, y] = flatten(view, m.v.subarray(i, i + 3)); b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y) } return b.map(r3) }

// ---------- features worth a dimension ----------
function features(shape, mesh) { // full cylinders (holes and bosses, with axis and span) and the heights of flat faces along x, y and z
  const oc = R.getOC(), groups = [], flats = [new Map(), new Map(), new Map()], s = shape.s, faces = s.faces
  for (const f of faces) {
    let c = null, y = null
    try {
      c = new oc.BRepAdaptor_Surface(f.wrapped, true)
      if (c.GetType() === oc.GeomAbs_SurfaceType.GeomAbs_Plane) {
        const q = c.Plane(), ax = q.Axis(), l = ax.Location(), d = ax.Direction(), k = [d.X(), d.Y(), d.Z()].findIndex(v => Math.abs(v) > 0.99999), at = [l.X(), l.Y(), l.Z()]; [d, l, ax, q].forEach(o => o.delete())
        if (k >= 0) { const h = Math.round(at[k] * 100) / 100; flats[k].set(h, (flats[k].get(h) || 0) + R.measureArea(f)) } continue
      }
      if (c.GetType() !== oc.GeomAbs_SurfaceType.GeomAbs_Cylinder) continue
      y = c.Cylinder(); const ax = y.Axis(), l = ax.Location(), d = ax.Direction(); let D = [d.X(), d.Y(), d.Z()], P = [l.X(), l.Y(), l.Z()]; const rad = y.Radius(), v0 = c.FirstVParameter(), v1 = c.LastVParameter(), ang = Math.abs(c.LastUParameter() - c.FirstUParameter())
      const hole = y.Direct() !== (f.wrapped.Orientation() === oc.TopAbs_Orientation.TopAbs_FORWARD); [ax, l, d].forEach(o => o.delete())
      let t = [v0, v1]; const big = D.reduce((m, q, i) => Math.abs(q) > Math.abs(D[m]) + 1e-6 ? i : m, 0); if (D[big] < 0) { D = D.map(q => -q); t = [-v1, -v0] }
      const o = dot(P, D), foot = P.map((q, i) => q - D[i] * o); t = t.map(q => q + o)
      const g = groups.find(g => g.hole === hole && Math.abs(g.r - rad) < 5e-3 && dot(g.D, D) > 0.99999 && Math.hypot(...g.foot.map((q, i) => q - foot[i])) < 0.01 && t[0] < g.t[1] + 0.02 && t[1] > g.t[0] - 0.02)
      if (g) { g.area += ang * (t[1] - t[0]); g.t = [Math.min(g.t[0], t[0]), Math.max(g.t[1], t[1])] } else groups.push({ hole, r: rad, D, foot, t, area: ang * (t[1] - t[0]) })
    } catch { /* not a face we can describe */ } finally { y?.delete(); c?.delete(); f.delete() }
  }
  s.delete()
  const tree = buildTree(mesh), solid = p => crossings(tree, ...p, 0.5773, 0.5771, 0.5775).length % 2 === 1, at = (g, t) => g.foot.map((q, i) => q + g.D[i] * t)
  // Is there a floor just past this end? Asked close to the wall, so a post in the middle of a groove doesn't matter.
  const shut = (g, t) => { const u = unit(cross(g.D, Math.abs(g.D[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), w = cross(g.D, u), c = at(g, t); let n = 0; for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + 0.2, r = g.r - Math.min(0.15, g.r * 0.1); if (solid(c.map((q, k) => q + r * (u[k] * Math.cos(a) + w[k] * Math.sin(a))))) n++ } return n > 3 }
  const full = groups.filter(g => g.area > 0.85 * TAU * (g.t[1] - g.t[0]) && g.t[1] - g.t[0] > 0.05).map(g => ({ hole: g.hole, d: r3(2 * g.r), dir: g.D.map(r3), from: at(g, g.t[0]).map(r3), to: at(g, g.t[1]).map(r3), depth: r3(g.t[1] - g.t[0]), t: g.t, foot: g.foot, blind: g.hole && (shut(g, g.t[0] - 0.05) || shut(g, g.t[1] + 0.05)) }))
  // A wider hole that sits on a narrower one is its counterbore.
  for (const a of full.filter(q => q.hole).sort((p, q) => p.d - q.d)) for (const b of full) if (b.hole && !b.gone && b !== a && !a.gone && b.d > a.d + 0.05 && !a.cbore && dot(a.dir, b.dir) > 0.9999 && Math.hypot(...a.foot.map((q, i) => q - b.foot[i])) < 0.02 && a.t[0] < b.t[1] + 0.05 && a.t[1] > b.t[0] - 0.05) { a.cbore = { d: b.d, depth: b.depth }; b.gone = true; a.t = [Math.min(a.t[0], b.t[0]), Math.max(a.t[1], b.t[1])]; const p = at({ foot: a.foot, D: a.dir }, a.t[0]), q = at({ foot: a.foot, D: a.dir }, a.t[1]); a.from = p.map(r3); a.to = q.map(r3); a.depth = r3(a.t[1] - a.t[0]); { const g = { foot: a.foot, D: a.dir, r: a.d / 2 }; a.blind = shut(g, a.t[0] - 0.05) || shut(g, a.t[1] + 0.05) } }
  return { rounds: full.filter(q => !q.gone).map(({ t, foot, gone, ...q }) => q), levels: flats.map(m => [...m].map(([at, area]) => ({ at, area: r3(area) })).sort((a, b) => a.at - b.at)) }
}
// Where a numbered bubble should point: the middle of the widest patch of each part that is really visible.
function anchors(meshes, view) {
  const b = boxFlat(meshes, view), N = 240, k = N / Math.max(b[2] - b[0], b[3] - b[1], 1), W = Math.ceil((b[2] - b[0]) * k) + 1, H = Math.ceil((b[3] - b[1]) * k) + 1, z = new Float32Array(W * H).fill(-Infinity), id = new Int16Array(W * H).fill(-1)
  meshes.forEach((m, n) => {
    const q = new Float32Array(m.v.length); for (let i = 0; i < q.length; i += 3) { const p = flatten(view, m.v.subarray(i, i + 3)); q[i] = (p[0] - b[0]) * k; q[i + 1] = (p[1] - b[1]) * k; q[i + 2] = p[2] }
    for (let t = 0; t < m.i.length; t += 3) {
      const [A, B, C] = [m.i[t] * 3, m.i[t + 1] * 3, m.i[t + 2] * 3], d = (q[B] - q[A]) * (q[C + 1] - q[A + 1]) - (q[C] - q[A]) * (q[B + 1] - q[A + 1]); if (d <= 1e-9) continue
      const x0 = Math.max(0, Math.ceil(Math.min(q[A], q[B], q[C]))), x1 = Math.min(W - 1, Math.floor(Math.max(q[A], q[B], q[C]))), y0 = Math.max(0, Math.ceil(Math.min(q[A + 1], q[B + 1], q[C + 1]))), y1 = Math.min(H - 1, Math.floor(Math.max(q[A + 1], q[B + 1], q[C + 1])))
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const u = ((q[C] - q[B]) * (y - q[B + 1]) - (q[C + 1] - q[B + 1]) * (x - q[B])) / d, w = ((q[A] - q[C]) * (y - q[C + 1]) - (q[A + 1] - q[C + 1]) * (x - q[C])) / d; if (u < -1e-6 || w < -1e-6 || u + w > 1 + 1e-6) continue
        const h = u * q[A + 2] + w * q[B + 2] + (1 - u - w) * q[C + 2], o = y * W + x; if (h > z[o]) { z[o] = h; id[o] = n }
      }
    }
  })
  const far = new Int16Array(W * H), out = {} // steps to the nearest pixel of something else
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = y * W + x, me = id[o], up = y && id[o - W] === me ? far[o - W] : 0, le = x && id[o - 1] === me ? far[o - 1] : 0; far[o] = Math.min(up, le) + 1 }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const o = y * W + x, me = id[o], dn = y < H - 1 && id[o + W] === me ? far[o + W] : 0, ri = x < W - 1 && id[o + 1] === me ? far[o + 1] : 0; far[o] = Math.min(far[o], Math.min(dn, ri) + 1); if (me >= 0 && far[o] > (out[me]?.f || 0)) out[me] = { f: far[o], x, y } }
  return Object.fromEntries(meshes.map((m, n) => [m.name, out[n] ? [r3(out[n].x / k + b[0]), r3(out[n].y / k + b[1])] : flatten(view, m.box.min.map((q, i) => (q + m.box.max[i]) / 2)).slice(0, 2).map(r3).concat(1)])) // fully covered: its middle, marked with a 1
}

/** parts: from core.run(). names: which to draw (default all). explode: pull the isometric view apart. hidden: also work out hidden edges. */
export function drawing(parts, { parts: names, explode = false, hidden = true, views = ['front', 'top', 'right', 'iso'] } = {}) {
  const want = names?.length ? parts.filter(p => names.includes(p.name)) : parts; if (!want.length) throw Error('There is no part with that name to draw.')
  const meshes = want.map(p => meshPart(p)), out = {}, apart = explode && want.length > 1 ? want.map(p => p.explode ? { ...p, shape: p.shape.move(...p.explode) } : p) : null, far = apart?.map(p => meshPart(p)); let nearSeams, farSeams
  for (const view of views) {
    const src = view === 'iso' && apart ? apart : want, ms = view === 'iso' && apart ? far : meshes, all = R.makeCompound(src.map(p => p.shape.s)); // takes over the solids
    let v
    try { v = project(all, view, hidden && view !== 'iso', src === apart ? farSeams ??= seams(all) : nearSeams ??= seams(all)) } catch { v = rough(ms, view) } finally { try { all.delete() } catch { /* fine */ } }
    out[view] = { ...v, box: boxFlat(ms, view) }
  }
  const lo = [0, 1, 2].map(k => Math.min(...meshes.map(m => m.box.min[k]))), hi = [0, 1, 2].map(k => Math.max(...meshes.map(m => m.box.max[k])))
  const info = want.map((p, n) => { const single = want.length === 1; return { name: p.name, kind: p.kind, color: p.color, flip: p.flip, volume: r3(p.shape.volume), size: meshes[n].box.size.map(r3), ...(single && { ...features(p.shape, meshes[n]) }) } })
  return { views: out, box: { min: lo.map(r3), max: hi.map(r3), size: hi.map((q, k) => r3(q - lo[k])) }, exploded: !!apart, parts: info, anchors: views.includes('iso') && want.length > 1 ? anchors(far || meshes, 'iso') : {} }
}
