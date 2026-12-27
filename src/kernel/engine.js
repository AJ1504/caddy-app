// Geometry engine under Caddy's vocabulary.
// Every shape is a recipe (`geo`) plus a rigid placement `T`. Nothing is computed until a part needs it, and results
// are cached by recipe, so moving a slider only rebuilds what actually changed (and a left wheel is a right wheel, moved).
// Speed comes from three tricks: chains of cuts run as one multi-tool boolean, straight-through holes are drawn into the
// 2D outline before extruding, and faces are only merged once at the end.
import * as R from 'replicad'

let oc = null
export const setOC = o => { oc = o; R.setOC(o) }

// ---------- rigid transforms: 12 numbers, row major ----------
export const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]
const clean = v => { const r = Math.round(v); return Math.abs(v - r) < 1e-10 ? r + 0 : v }
export const mul = (a, b) => {
  const o = new Array(12)
  for (let r = 0; r < 3; r++) { const i = r * 4; for (let c = 0; c < 4; c++) o[i + c] = clean(a[i] * b[c] + a[i + 1] * b[4 + c] + a[i + 2] * b[8 + c] + (c === 3 ? a[i + 3] : 0)) }
  return o
}
export const inv = m => {
  const o = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0]
  for (let r = 0; r < 3; r++) o[r * 4 + 3] = clean(-(o[r * 4] * m[3] + o[r * 4 + 1] * m[7] + o[r * 4 + 2] * m[11]))
  return o
}
export const shift = (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z]
export const turn = (deg, [x, y, z], [px, py, pz] = [0, 0, 0]) => {
  const l = Math.hypot(x, y, z); if (!(l > 0)) throw Error('rot: the axis must not be zero'); x /= l; y /= l; z /= l
  const a = deg * Math.PI / 180, c = clean(Math.cos(a)), s = clean(Math.sin(a)), t = 1 - c
  const r = [t * x * x + c, t * x * y - s * z, t * x * z + s * y, 0, t * x * y + s * z, t * y * y + c, t * y * z - s * x, 0, t * x * z - s * y, t * y * z + s * x, t * z * z + c, 0].map(clean)
  return mul(mul(shift(px, py, pz), r), shift(-px, -py, -pz))
}
const isId = m => m.every((v, i) => Math.abs(v - ID[i]) < 1e-9)
export const apply = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]]
export const boxOf = (m, b) => {
  const lo = [], hi = []
  for (let r = 0; r < 3; r++) { let a = m[r * 4 + 3], z = a; for (let c = 0; c < 3; c++) { const p = m[r * 4 + c] * b[0][c], q = m[r * 4 + c] * b[1][c]; a += Math.min(p, q); z += Math.max(p, q) } lo.push(a); hi.push(z) }
  return [lo, hi]
}
const touch = (a, b, g = 0.05) => [0, 1, 2].every(i => a[0][i] < b[1][i] + g && b[0][i] < a[1][i] + g)
const uni = bs => [[0, 1, 2].map(i => Math.min(...bs.map(b => b[0][i]))), [0, 1, 2].map(i => Math.max(...bs.map(b => b[1][i])))]

// ---------- recipe keys ----------
const num = v => String(Math.round(v * 1e6) / 1e6 + 0)
const tkey = m => isId(m) ? '' : m.map(num).join()
function hash(s) { // two 53-bit hashes: collisions are not a practical concern
  let o = ''
  for (const seed of [0, 9173]) {
    let a = 0xdeadbeef ^ seed, b = 0x41c6ce57 ^ seed
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677) }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
    o += (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + '.'
  }
  return o
}
const pkey = l => l.c ? `c${num(l.c[0])},${num(l.c[1])},${num(l.r)}` : l.s.map(s => s.t + s.p.map(q => num(q[0]) + ',' + num(q[1])).join(' ')).join(';')

// ---------- 2D outlines ----------
// A loop is a circle {c:[x,y],r} or a closed chain {s:[{t:'l'|'a'|'b',p:[start,...inner points]}]} (line, 3-point arc, spline).
export const circle = (x, y, r) => ({ c: [x, y], r })
export const chain = pts => ({ s: pts.map(p => ({ t: 'l', p: [[+p[0], +p[1]]] })) })
export function roundRect(w, d, r) {
  const x = w / 2, y = d / 2, k = r * (1 - Math.SQRT1_2), l = (...p) => ({ t: 'l', p: [p] }), a = (p, q) => ({ t: 'a', p: [p, q] })
  if (!(r > 1e-6)) return chain([[-x, -y], [x, -y], [x, y], [-x, y]])
  return { s: [l(-x + r, -y), a([x - r, -y], [x - k, -y + k]), l(x, -y + r), a([x, y - r], [x - k, y - k]), l(x - r, y), a([-x + r, y], [-x + k, y - k]), l(-x, y - r), a([-x, -y + r], [-x + k, -y + k])] }
}
// Rounds the corners of a polygon; r is cut back where a side is too short.
export function roundPoly(pts, r, warn) {
  const n = pts.length, out = []; let small = r
  pts.forEach((b, i) => {
    const a = pts[(i + n - 1) % n], c = pts[(i + 1) % n], u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]], lu = Math.hypot(...u), lv = Math.hypot(...v)
    const ang = Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (lu * lv)))) / 2
    if (!(ang > 1e-3) || Math.PI / 2 - ang < 1e-3) return out.push({ t: 'l', p: [b] })
    const q = Math.min(r, 0.49 * Math.min(lu, lv) * Math.tan(ang)); small = Math.min(small, q)
    const d = q / Math.tan(ang), h = q / Math.sin(ang), m = [u[0] / lu + v[0] / lv, u[1] / lu + v[1] / lv], lm = Math.hypot(...m)
    out.push({ t: 'a', p: [[b[0] + u[0] / lu * d, b[1] + u[1] / lu * d], [b[0] + m[0] / lm * (h - q), b[1] + m[1] / lm * (h - q)]] }, { t: 'l', p: [[b[0] + v[0] / lv * d, b[1] + v[1] / lv * d]] })
  })
  if (small < r * 0.95) warn(`corner radius ${r} mm did not fit everywhere, used ${small.toFixed(1)} mm on the short sides`)
  return { s: out }
}
const loopMap = (l, m) => {
  const f = ([x, y]) => [m[0] * x + m[1] * y + m[3], m[4] * x + m[5] * y + m[7]]
  return l.c ? { c: f(l.c), r: l.r } : { s: l.s.map(s => ({ t: s.t, p: s.p.map(f) })) }
}
function flat(l) { // outline as straight pieces, for inside/overlap tests only
  if (l.flat) return l.flat
  const o = []
  if (l.c) for (let i = 0; i < 48; i++) o.push([l.c[0] + l.r * Math.cos(i * Math.PI / 24), l.c[1] + l.r * Math.sin(i * Math.PI / 24)])
  else l.s.forEach((s, i) => {
    if (s.t !== 'a') return o.push(...s.p)
    const [a, b] = s.p, c = l.s[(i + 1) % l.s.length].p[0], g = centre(a, b, c); if (!g) return o.push(a, b)
    const w = p => Math.atan2(p[1] - g[1], p[0] - g[0]), a0 = w(a), full = v => ((v % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
    let sweep = full(w(c) - a0); if (full(w(b) - a0) > sweep) sweep -= 2 * Math.PI
    const n = Math.max(2, Math.ceil(Math.abs(sweep) / 0.13)), R0 = Math.hypot(a[0] - g[0], a[1] - g[1])
    for (let k = 0; k < n; k++) o.push([g[0] + R0 * Math.cos(a0 + sweep * k / n), g[1] + R0 * Math.sin(a0 + sweep * k / n)])
  })
  Object.defineProperty(l, 'flat', { value: o }); return o
}
const centre = (a, b, c) => {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1])); if (Math.abs(d) < 1e-9) return null
  const q = p => p[0] * p[0] + p[1] * p[1]
  return [(q(a) * (b[1] - c[1]) + q(b) * (c[1] - a[1]) + q(c) * (a[1] - b[1])) / d, (q(a) * (c[0] - b[0]) + q(b) * (a[0] - c[0]) + q(c) * (b[0] - a[0])) / d]
}
const area = p => { let s = 0; for (let i = 0, n = p.length; i < n; i++) { const a = p[i], b = p[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1] } return s / 2 }
const inside = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c } return c }
const bb = p => [Math.min(...p.map(q => q[0])), Math.min(...p.map(q => q[1])), Math.max(...p.map(q => q[0])), Math.max(...p.map(q => q[1]))]
const ptSeg = (p, a, b) => { const x = b[0] - a[0], y = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1))); return Math.hypot(p[0] - a[0] - t * x, p[1] - a[1] - t * y) }
// Do two outlines keep at least a sliver of distance? (crossings count as touching)
function apart(A, B) {
  const gap = 0.02 + 0.003 * Math.max(A.r || 0, B.r || 0)
  if (A.c && B.c) { const d = Math.hypot(A.c[0] - B.c[0], A.c[1] - B.c[1]); return d > A.r + B.r + 0.02 || d < Math.abs(A.r - B.r) - 0.02 }
  const a = flat(A), b = flat(B), x = bb(a), y = bb(b)
  if (x[0] > y[2] + gap || y[0] > x[2] + gap || x[1] > y[3] + gap || y[1] > x[3] + gap) return true
  const near = (P, q0, q1) => { const lo = [Math.min(q0[0], q1[0]) - gap, Math.min(q0[1], q1[1]) - gap], hi = [Math.max(q0[0], q1[0]) + gap, Math.max(q0[1], q1[1]) + gap]
    for (let i = 0; i < P.length; i++) { const r = P[i], s = P[(i + 1) % P.length]
      if (Math.max(r[0], s[0]) < lo[0] || Math.min(r[0], s[0]) > hi[0] || Math.max(r[1], s[1]) < lo[1] || Math.min(r[1], s[1]) > hi[1]) continue
      if (ptSeg(r, q0, q1) < gap || ptSeg(s, q0, q1) < gap || ptSeg(q0, r, s) < gap || ptSeg(q1, r, s) < gap) return true
      const o = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0])
      if (o(r, s, q0) * o(r, s, q1) < 0 && o(q0, q1, r) * o(q0, q1, s) < 0) return true }
    return false }
  for (let i = 0; i < b.length; i++) if (near(a, b[i], b[(i + 1) % b.length])) return false
  return true
}

// ---------- recipes ----------
const geo = (type, body, b, more) => ({ type, key: hash(type + '|' + body), b, ...more })
export const prism = (loops, h) => {
  const b = bb(flat(loops[0])), g = loops[0].c ? loops[0].r * 0.01 : 0.02
  return geo('prism', num(h) + '|' + loops.map(pkey).join('/'), [[b[0] - g, b[1] - g, 0], [b[2] + g, b[3] + g, h]], { loops, h })
}
// A flat region cut or joined in 2D and then extruded: much cheaper than doing the same with solids.
// region: {loops} | {fuse:[regions]} | {base, cut:[regions]}
const regOf = g => g.type === 'prism' ? { loops: g.loops } : g.reg
const regMap = (q, m) => q.loops ? { loops: q.loops.map(l => loopMap(l, m)) } : q.fuse ? { fuse: q.fuse.map(o => regMap(o, m)) } : { base: regMap(q.base, m), cut: q.cut.map(o => regMap(o, m)) }
const regKey = q => q.loops ? '(' + q.loops.map(pkey).join('/') + ')' : q.fuse ? 'F[' + q.fuse.map(regKey).sort().join() + ']' : 'C[' + regKey(q.base) + '-' + q.cut.map(regKey).sort().join() + ']'
const regBox = q => { if (q.base) return regBox(q.base); if (q.loops) { const b = bb(flat(q.loops[0])), g = 0.02 + (q.loops[0].r || 0) * 0.01; return [b[0] - g, b[1] - g, b[2] + g, b[3] + g] } const l = q.fuse.map(regBox); return [Math.min(...l.map(b => b[0])), Math.min(...l.map(b => b[1])), Math.max(...l.map(b => b[2])), Math.max(...l.map(b => b[3]))] }
const sheet = (reg, h) => { if (reg.loops) return prism(reg.loops, h); const b = regBox(reg); return geo('sheet', num(h) + regKey(reg), [[b[0], b[1], 0], [b[2], b[3], h]], { reg, h }) }
const isFlat = g => g.type === 'prism' || g.type === 'sheet'
const upright = T => Math.abs(Math.abs(T[10]) - 1) < 1e-9
// Closed [radius, z] profile turned around Z.
export const lathe = pts => {
  if (pts.some(p => p[0] < -1e-6)) throw Error('spin: the radius (first number) must not be negative')
  const r = Math.max(...pts.map(p => p[0])), z = pts.map(p => p[1])
  return geo('lathe', pts.map(p => num(p[0]) + ',' + num(p[1])).join(' '), [[-r, -r, Math.min(...z)], [r, r, Math.max(...z)]], { pts })
}
export const sphere = r => geo('sphere', num(r), [[-r, -r, -r], [r, r, r]], { r })
// Outlines at several heights joined by straight walls. Each needs the same number of pieces. layers: [[loop, z], ...]
export const stack = layers => { const g = prism([layers[0][0]], 1).b, z = layers.map(l => l[1]); return geo('stack', layers.map(([l, z]) => num(z) + ':' + pkey(l)).join('/'), [[g[0][0], g[0][1], z[0]], [g[1][0], g[1][1], z.at(-1)]], { layers }) }
const okey = o => o.g.key + '@' + tkey(o.T)
const many = l => l.map(okey).sort().join(' ')
export function cutGeo(base, tools) { // tools: [{g,T}] in the base's frame
  tools = tools.filter(t => touch(boxOf(t.T, t.g.b), base.b)); if (!tools.length) return base
  if (base.type === 'cut') { tools = [...base.tools, ...tools]; base = base.base }
  if (isFlat(base)) { // straight-through cuts happen in 2D: clean holes join the outline, the rest cut the flat region
    const keep = [], loops = base.type === 'prism' ? [...base.loops] : null, cross = []
    for (const t of tools) {
      const g = t.g, b = isFlat(g) && upright(t.T) && boxOf(t.T, g.b)
      if (!b || b[0][2] > 1e-4 || b[1][2] < base.h - 1e-4) { keep.push(t); continue }
      if (loops && g.type === 'prism' && g.loops.length === 1) {
        const l = loopMap(g.loops[0], t.T), p = flat(l)
        if (loops.every(o => apart(o, l)) && inside(p[0], flat(loops[0])) && loops.slice(1).every(o => !inside(p[0], flat(o)) && !inside(flat(o)[0], p))) { loops.push(l); continue }
        if (loops.slice(1).some(o => apart(o, l) && inside(p[0], flat(o)))) continue // already inside a hole
      }
      cross.push(regMap(regOf(g), t.T))
    }
    if (loops && loops.length > base.loops.length) base = Object.assign(prism(loops, base.h), base.gear && { gear: base.gear })
    if (cross.length) { const q = regOf(base); base = sheet(q.base ? { base: q.base, cut: [...q.cut, ...cross] } : { base: q, cut: cross }, base.h) }
    tools = keep; if (!tools.length) return base
  }
  const seen = new Set(); tools = tools.filter(t => { const k = okey(t); return !seen.has(k) && seen.add(k) })
  return geo('cut', base.key + '-' + many(tools), base.b, { base, tools })
}
export function fuseGeo(list) { // list: [{g,T}], first one's T is the identity
  const seen = new Set()
  list = list.flatMap(o => o.g.type === 'fuse' ? o.g.list.map(q => ({ g: q.g, T: mul(o.T, q.T) })) : [o]).filter(t => { const k = okey(t); return !seen.has(k) && seen.add(k) })
  const [f] = list
  if (isFlat(f.g) && isId(f.T)) { // equally thick flat shapes at the same height join in 2D
    const same = o => { if (!isFlat(o.g) || !upright(o.T)) return false; const b = boxOf(o.T, o.g.b); return Math.abs(b[0][2]) < 1e-6 && Math.abs(b[1][2] - f.g.h) < 1e-6 }
    const flats = list.filter(same)
    if (flats.length > 1) list = [{ g: sheet({ fuse: flats.flatMap(o => { const q = regMap(regOf(o.g), o.T); return q.fuse || [q] }) }, f.g.h), T: ID }, ...list.filter(o => !flats.includes(o))]
  }
  return list.length === 1 && isId(list[0].T) ? list[0].g : geo('fuse', many(list), uni(list.map(o => boxOf(o.T, o.g.b))), { list })
}
export const commonGeo = (a, o) => {
  const b = boxOf(o.T, o.g.b), lo = a.b[0].map((v, i) => Math.max(v, b[0][i])), hi = a.b[1].map((v, i) => Math.max(lo[i], Math.min(v, b[1][i])))
  return geo('common', a.key + '&' + okey(o), [lo, hi], { a, o })
}
let once = 0
export const roundGeo = (g, T, kind, r, which) => {
  const fn = typeof which === 'function', up = ['top', 'bottom', 'vertical'].includes(which)
  return geo('round', [kind, num(r), fn ? 'fn' + ++once : which, up ? [T[8], T[9], T[10]].map(num).join() : '', g.key].join('|'), g.b, { g, T, kind, r, which })
}
// Mirror across the local YZ plane, pushed down to the leaves so nothing is copied.
const flipT = m => [m[0], -m[1], -m[2], -m[3], -m[4], m[5], m[6], m[7], -m[8], m[9], m[10], m[11]].map(v => v + 0)
export function mirrorGeo(g) {
  const m = o => ({ g: mirrorGeo(o.g), T: flipT(o.T) }), X = [-1, 0, 0, 0, 0, 1, 0, 0]
  if (g.type === 'prism') return prism(g.loops.map(l => loopMap(l, X)), g.h)
  if (g.type === 'sheet') return sheet(regMap(g.reg, X), g.h)
  if (g.type === 'stack') return stack(g.layers.map(([l, z]) => [loopMap(l, X), z]))
  if (g.type === 'cut') { const t = g.tools.map(m); return geo('cut', mirrorGeo(g.base).key + '-' + many(t), [[-g.b[1][0], g.b[0][1], g.b[0][2]], [-g.b[0][0], g.b[1][1], g.b[1][2]]], { base: mirrorGeo(g.base), tools: t }) }
  if (g.type === 'fuse') return fuseGeo(g.list.map(m))
  if (g.type === 'common') return commonGeo(mirrorGeo(g.a), m(g.o))
  if (g.type === 'round' && typeof g.which !== 'function') return roundGeo(mirrorGeo(g.g), flipT(g.T), g.kind, g.r, g.which)
  if (g.type === 'round') return geo('mirror', g.key, [[-g.b[1][0], g.b[0][1], g.b[0][2]], [-g.b[0][0], g.b[1][1], g.b[1][2]]], { g })
  if (g.type === 'mirror') return g.g
  return g // lathe and sphere are their own mirror image
}

// ---------- OpenCascade ----------
const cache = new Map(), MAX = 500
export const stats = { hits: 0, made: 0 }
const slot = g => { let c = cache.get(g.key); if (c) { cache.delete(g.key); cache.set(g.key, c) } else cache.set(g.key, c = {}); return c }
// Drop the least recently used results. Only called between builds, so nothing in use disappears.
export function trim(max = MAX) { for (const [k, c] of cache) { if (cache.size <= max) break; cache.delete(k); for (const s of new Set([c.raw, c.done])) try { s?.delete() } catch { /* gone already */ } } }

let doing = ''
export const activity = () => doing
export const setActivity = s => { doing = s }
const scope = () => { const l = []; const r = o => (l.push(o), o); r.end = () => l.forEach(o => { try { o.delete() } catch { /* fine */ } }); return r }
const wrap = s => { const o = R.cast(s); s.delete(); return o }
function wire(r, loop, ccw, z = 0) {
  const P = q => r(new oc.gp_Pnt(q[0], q[1], z))
  if (loop.c) { const e = R.makeCircle(loop.r, [...loop.c, 0], [0, 0, ccw ? 1 : -1]); r(e); return r(r(new oc.BRepBuilderAPI_MakeWire(e.wrapped)).Wire()) }
  let s = loop.s
  if (area(flat(loop)) > 0 !== ccw) { const n = s.length; s = s.map((_, i) => { const j = n - 1 - i; return { t: s[j].t, p: [s[(j + 1) % n].p[0], ...s[j].p.slice(1).reverse()] } }) }
  const V = s.map(q => r(r(new oc.BRepBuilderAPI_MakeVertex(P(q.p[0]))).Vertex())), w = r(new oc.BRepBuilderAPI_MakeWire())
  s.forEach((q, i) => {
    const j = (i + 1) % s.length, a = q.p[0], b = s[j].p[0]; let e
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) throw Error('the outline has two identical points in a row')
    if (q.t === 'l' || (q.t === 'a' && !centre(a, q.p[1], b))) e = new oc.BRepBuilderAPI_MakeEdge(V[i], V[j])
    else if (q.t === 'a') e = new oc.BRepBuilderAPI_MakeEdge(r(r(new oc.GC_MakeArcOfCircle(P(a), P(q.p[1]), P(b))).Value()), V[i], V[j])
    else { const pts = [...q.p, b], A = r(new oc.NCollection_Array1_gp_Pnt(1, pts.length)); pts.forEach((p, k) => A.SetValue(k + 1, P(p))); e = new oc.BRepBuilderAPI_MakeEdge(r(r(new oc.GeomAPI_PointsToBSpline(A, 3, 5, oc.GeomAbs_Shape.GeomAbs_C2, 0.002)).Curve()), V[i], V[j]) }
    w.Add(r(r(e).Edge()))
  })
  if (!w.IsDone()) throw Error('the outline does not close')
  return r(w.Wire())
}
function face(r, loops) {
  const pln = r(new oc.gp_Pln(r(new oc.gp_Pnt(0, 0, 0)), r(new oc.gp_Dir(0, 0, 1)))), f = r(new oc.BRepBuilderAPI_MakeFace(pln, wire(r, loops[0], true), true))
  for (const l of loops.slice(1)) f.Add(wire(r, l, false))
  if (!f.IsDone()) throw Error('the outline could not be filled')
  return r(f.Face())
}
const extrude = (r, f, h) => wrap(r(new oc.BRepPrimAPI_MakePrism(f, r(new oc.gp_Vec(0, 0, h)), false, true)).Shape())
function makePrism(g) {
  const r = scope()
  try {
    if (g.loops.length === 1 && g.loops[0].c && !g.loops[0].c[0] && !g.loops[0].c[1]) return wrap(r(new oc.BRepPrimAPI_MakeCylinder(g.loops[0].r, g.h)).Shape())
    return extrude(r, face(r, g.loops), g.h)
  } finally { r.end() }
}
const merged = (r, s) => { const u = r(new oc.ShapeUpgrade_UnifySameDomain(s, true, true, false)); u.SetAngularTolerance(0.001); u.Build(); return r(u.Shape()) }
function region(r, q) {
  if (q.loops) return face(r, q.loops)
  const [op, a, l] = q.fuse ? ['BRepAlgoAPI_Fuse', q.fuse[0], q.fuse.slice(1)] : ['BRepAlgoAPI_Cut', q.base, q.cut]
  return merged(r, general(r, op, region(r, a), l.map(o => region(r, o))))
}
function makeSheet(g) {
  const r = scope()
  try {
    try { const s = extrude(r, region(r, g.reg), g.h); const l = s.solids, n = l.length; l.forEach(o => o.delete()); if (g.reg.base || n === 1) return s; s.delete() } catch { /* do it with solids instead */ }
    const solid = q => q.loops ? prism(q.loops, g.h) : q.fuse ? geo('fuse', '3d' + regKey(q), g.b, { list: q.fuse.map(o => ({ g: solid(o), T: ID })) }) : geo('cut', '3d' + regKey(q), g.b, { base: solid(q.base), tools: q.cut.map(o => ({ g: solid(o), T: ID })) })
    return finished(solid(g.reg)).clone()
  } finally { r.end() }
}
function makeLathe(g) { // drawn flat as [radius, z], turned about Y, then stood up
  const r = scope()
  try {
    const ax = r(new oc.gp_Ax1(r(new oc.gp_Pnt(0, 0, 0)), r(new oc.gp_Dir(0, 1, 0))))
    return R.cast(moved(r, r(r(new oc.BRepPrimAPI_MakeRevol(face(r, [chain(g.pts)]), ax, 2 * Math.PI, false)).Shape()), turn(90, [1, 0, 0])))
  } finally { r.end() }
}
function makeStack(g) {
  const r = scope()
  try {
    const t = r(new oc.BRepOffsetAPI_ThruSections(true, true, 1e-6)); t.CheckCompatibility(false)
    for (const [l, z] of g.layers) t.AddWire(wire(r, l, true, z))
    t.Build(); return wrap(t.Shape())
  } finally { r.end() }
}
const moved = (r, s, T) => { if (isId(T)) return s; const t = r(new oc.gp_Trsf()); t.SetValues(...T); return r(s.Moved(r(new oc.TopLoc_Location(t)), false)) }
function general(r, op, first, rest) { // one general-fuse pass over every tool
  const a = r(new oc.NCollection_List_TopoDS_Shape()), b = r(new oc.NCollection_List_TopoDS_Shape()), f = r(new oc[op]())
  a.Append(first); rest.forEach(o => b.Append(o))
  f.SetArguments(a); f.SetTools(b); f.SetNonDestructive(true); f.SetToFillHistory(false); f.Build()
  if (!f.IsDone() || f.HasErrors()) throw Error('boolean failed')
  return r(f.Shape())
}
function boolean(op, first, rest) {
  const r = scope()
  try { return R.cast(general(r, op, moved(r, made(first.g).wrapped, first.T), rest.map(o => moved(r, made(o.g).wrapped, o.T)))) } finally { r.end() }
}
const words = { BRepAlgoAPI_Fuse: 'joining shapes', BRepAlgoAPI_Cut: 'cutting a shape', BRepAlgoAPI_Common: 'intersecting shapes' }
const bool = (op, first, rest) => {
  try { return boolean(op, first, rest) } catch (e) { if (rest.length < 2) throw e }
  // One awkward tool can spoil the batch: retry one at a time.
  let s = null
  for (const o of rest) { const f = s ? { g: { key: 'tmp' + ++once, tmp: s }, T: ID } : first; const n = boolean(op, f, [o]); s = n }
  return s
}
const boundsOf = s => { const b = s.boundingBox, v = b.bounds; b.delete(); return v }
const volume = s => { const p = new oc.GProp_GProps(); oc.BRepGProp.VolumeProperties(s.wrapped, p, false, false, false); const v = p.Mass(); p.delete(); return v }
// The raw solid: correct, but flat faces may still be split where shapes met.
function made(g) {
  if (g.tmp) return g.tmp
  const c = slot(g); if (c.raw) { stats.hits++; return c.raw }
  stats.made++
  const was = doing, t0 = performance.now(); let s
  if (g.type === 'prism') { doing = 'extruding an outline'; s = makePrism(g) }
  else if (g.type === 'sheet') { doing = 'cutting an outline'; s = makeSheet(g) }
  else if (g.type === 'lathe') { doing = 'spinning a profile'; s = makeLathe(g) }
  else if (g.type === 'stack') { doing = 'joining outlines'; s = makeStack(g) }
  else if (g.type === 'sphere') { doing = 'making a ball'; s = R.makeSphere(g.r) }
  else if (g.type === 'round') s = makeRound(g, c)
  else if (g.type === 'mirror') { doing = 'mirroring a shape'; s = finished(g.g).clone().mirror('YZ') }
  else {
    const [op, f, rest] = g.type === 'cut' ? ['BRepAlgoAPI_Cut', { g: g.base, T: ID }, g.tools] : g.type === 'fuse' ? ['BRepAlgoAPI_Fuse', g.list[0], g.list.slice(1)] : ['BRepAlgoAPI_Common', { g: g.a, T: ID }, [g.o]]
    made(f.g); rest.forEach(o => made(o.g)); doing = words[op]; s = bool(op, f, rest)
  }
  doing = was
  if (stats.log) stats.log.push([Math.round(performance.now() - t0), g.type, (g.tools || g.list || []).length || g.which || g.loops?.length || ''])
  return c.raw = s
}
// The same solid with split faces merged, for rounding, showing and exporting.
export function finished(g) {
  const s = made(g), c = slot(g); if (c.done) return c.done
  if (!['cut', 'fuse', 'common'].includes(g.type)) return c.done = s
  const u = new oc.ShapeUpgrade_UnifySameDomain(s.wrapped, true, true, false)
  try { u.SetAngularTolerance(0.001); u.Build(); c.done = wrap(u.Shape()) } catch { c.done = s } finally { u.delete() }
  return c.done
}
export const placed = (g, T) => { const s = finished(g); if (isId(T)) return s.clone(); const r = scope(); try { return R.cast(moved(r, s.wrapped, T)) } finally { r.end() } }
// Rounds edges. If the radius can't fit, it steps down and says so (never silently).
function makeRound(g, c) {
  const fn = typeof g.which === 'function', T = fn ? g.T : g.T.map((v, i) => i % 4 === 3 ? 0 : v)
  const base = placed(g.g, T), [lo, hi] = boundsOf(base), v0 = Math.abs(volume(base))
  doing = g.kind === 'fillet' ? 'rounding edges' : 'bevelling edges'
  const pick = fn ? g.which : { vertical: e => e.inDirection('Z'), top: e => e.inPlane('XY', hi[2]), bottom: e => e.inPlane('XY', lo[2]) }[g.which]
  const back = s => { const r = scope(); try { return R.cast(moved(r, s.wrapped, inv(T))) } finally { r.end(); s.delete() } }
  for (const k of [1, 0.75, 0.5, 0.25]) {
    try {
      const out = base[g.kind](g.r * k, pick), v = volume(out)
      if (!(v > 0.3 * v0 && v < 1.5 * v0)) out.delete()
      else { base.delete(); if (k < 1) c.warn = `${g.kind} ${g.r} mm did not fit, used ${+(g.r * k).toFixed(2)} mm`; return back(out) }
    } catch { /* try smaller */ }
  }
  c.warn = `${g.kind} ${g.r} mm could not be made and was left off`
  return back(base)
}
export function warningsOf(g, out = [], seen = new Set()) {
  if (seen.has(g.key)) return out; seen.add(g.key)
  const w = cache.get(g.key)?.warn; if (w) out.push(w)
  for (const q of [g.g, g.base, g.a, g.o?.g, ...(g.tools || []).map(t => t.g), ...(g.list || []).map(t => t.g)]) if (q) warningsOf(q, out, seen)
  return out
}
export const volumeOf = g => { finished(g); const c = slot(g); return c.vol ??= volume(c.done) }
export const exactBox = (g, T) => { const s = placed(g, T), b = boundsOf(s); s.delete(); return b }
export const solidsOf = g => { const s = finished(g), c = slot(g); if (c.solids === undefined) { const l = s.solids; c.solids = l.length; l.forEach(o => o.delete()) } return c.solids }

export function meshOf(g, tol, ang) {
  const s = finished(g), c = slot(g), k = `m${tol}|${ang}`
  if (c[k]) return c[k]
  const m = s.mesh({ tolerance: tol, angularTolerance: ang }), e = s.meshEdges({ tolerance: tol, angularTolerance: ang })
  return c[k] = { v: new Float32Array(m.vertices), n: new Float32Array(m.normals), i: new Uint32Array(m.triangles), e: new Float32Array(e.lines) }
}
export const turnPoints = (a, m, dir) => {
  const o = new Float32Array(a.length), x = dir ? 0 : 1
  for (let i = 0; i < a.length; i += 3) for (let r = 0; r < 3; r++) o[i + r] = m[r * 4] * a[i] + m[r * 4 + 1] * a[i + 1] + m[r * 4 + 2] * a[i + 2] + x * m[r * 4 + 3]
  return o
}
// Overlap of two placed recipes, in mm3. Cached, since most pairs don't change when a slider moves.
const pairs = new Map()
export function overlap(a, b) {
  const T = mul(inv(a.T), b.T), k = a.g.key + tkey(T) + b.g.key
  if (!pairs.has(k)) { if (pairs.size > 4000) pairs.clear(); const g = commonGeo(a.g, { g: b.g, T }); let v = 0; try { v = volume(made(g)) } catch { /* no usable overlap */ } pairs.set(k, v) }
  return pairs.get(k)
}
export const exportSTEP = R.exportSTEP
