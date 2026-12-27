// Reads a design's motion list and works out the machine behind it: which parts are one rigid body, which joints join them,
// and which joints are geared together. A set of geared joints is one "dof": a single number phi that places all of them, so
// gears can't slip and linkages can't come apart, whichever part is pushed.
//   turn  phi is the angle of the leading axle in radians, without end      (spins and whatever keeps step with them)
//   servo phi is the angle (radians) or travel of the leading joint, with ends  (swings and slides that share a period)
import { amountAt } from '../kernel/motion.js'
import { roundParts } from './physics-shape.js'

const RAD = Math.PI / 180, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = a => Math.hypot(a[0], a[1], a[2])
const rot = e => e.type !== 'slide'
const coaxial = (a, b) => Math.abs(dot(a.axis, b.axis)) > .999 && len(cross(sub(a.at, b.at), a.axis)) < .05

export function planMachine(parts, motion, sim, S) {
  const by = new Map(parts.map(p => [p.name, p])), ground = Math.min(...parts.map(p => p.box.min[2]))
  let es = motion.map(m => ({ ...m, axis: m.axis.map(v => v / (len(m.axis) || 1)), parts: m.parts.filter(n => by.has(n)) })).filter(m => m.parts.length && (m.type === 'spin' ? m.rpm : m.path ? Math.max(...m.path) - Math.min(...m.path) > 1e-6 : m.amount))
  // ---------- wheels that stand on the ground ----------
  const wheel = e => {
    if (e.type !== 'spin' || Math.abs(e.axis[2]) > .2) return null
    let r = 0; for (const n of e.parts) for (const c of roundParts(by.get(n), e.axis, e.at) || []) r = Math.max(r, c.r)
    return r > 2 && e.at[2] - r < ground + 1.5 ? r : null
  }
  if (sim.mount !== 'table' && sim.mount !== 'desk' && sim.drive !== 'none') {
    // Both wheels of an axle in one entry: they can only steer if each turns by itself, so split them unless something joins them.
    es = es.flatMap(e => {
      if (!wheel(e) || e.parts.length < 2) return [e]
      const span = e.parts.map(n => { const b = by.get(n).box, k = [0, 1, 2].map(a => Math.abs(e.axis[a])).reduce((m, v, i, l) => v > l[m] ? i : m, 0); return [b.min[k], b.max[k], n] }).sort((a, b) => a[0] - b[0]), sets = []
      let end = -Infinity; for (const [lo, hi, n] of span) { if (lo > end + 1) sets.push([]); sets.at(-1).push(n); end = Math.max(end, hi) }
      return sets.length < 2 ? [e] : sets.map(parts => ({ ...e, parts }))
    })
    for (const e of es) e.wheel = wheel(e)
  }
  const wheels = es.filter(e => e.wheel), mount = sim.mount || (wheels.length ? 'free' : es.length ? 'table' : 'free')

  // ---------- which joints move as one ----------
  const root = es.map((_, i) => i), find = i => root[i] === i ? i : (root[i] = find(root[i])), join = (a, b) => { root[find(b)] = find(a) }
  const reach = e => { let r = 0, lo = Infinity, hi = -Infinity; for (const n of e.parts) { const { v } = by.get(n); for (let i = 0; i < v.length; i += 3) { const p = [v[i] - e.at[0], v[i + 1] - e.at[1], v[i + 2] - e.at[2]], z = dot(p, e.axis); lo = Math.min(lo, z); hi = Math.max(hi, z); r = Math.max(r, len([p[0] - z * e.axis[0], p[1] - z * e.axis[1], p[2] - z * e.axis[2]])) } } return { r, lo, hi } }
  const touch = (a, b) => a.parts.some(m => b.parts.some(n => { const p = by.get(m).box, q = by.get(n).box; return [0, 1, 2].every(i => p.min[i] < q.max[i] + .6 && q.min[i] < p.max[i] + .6) }))
  const geared = (a, b) => {
    if (a.parts.some(n => b.parts.includes(n))) return true
    if (coaxial(a, b)) return Math.abs(dot(a.axis, b.axis) * a.rpm - b.rpm) < 1e-3 * Math.abs(b.rpm)
    const c = dot(a.axis, b.axis); if (Math.abs(c) < .999) return touch(a, b)
    if (c * a.rpm * b.rpm > 0) return false // turning the same way: a belt at best, or two separate axles
    const A = reach(a), B = reach(b), d = len(cross(sub(b.at, a.at), a.axis)), z = dot(sub(b.at, a.at), a.axis), lo = c > 0 ? B.lo : -B.hi, hi = c > 0 ? B.hi : -B.lo
    return d < (A.r + B.r) * 1.03 + .5 && d > (A.r + B.r) * .75 && lo + z < A.hi && hi + z > A.lo
  }
  es.forEach((a, i) => es.forEach((b, j) => {
    if (j <= i || a.wheel || b.wheel) return
    const sa = a.type === 'spin', sb = b.type === 'spin'
    if (sa && sb) { if (geared(a, b)) join(i, j) } else if (!sa && !sb) { if (Math.abs(a.period - b.period) < 1e-3 * a.period) join(i, j) }
    else { const s = sa ? a : b, w = sa ? b : a, n = w.period * Math.abs(s.rpm) / 60; if (n > .99 && n < 24.5 && Math.abs(n - Math.round(n)) < .01) join(i, j) }
  }))

  // ---------- one number per set ----------
  const dofs = [], raw = (e, t) => { const k = e.path ? Math.floor(t / e.period) * (e.path.at(-1) - e.path[0]) : 0; return (amountAt(e, t) + k) * (rot(e) ? RAD : S) }
  const turn = (list, rate, lead) => { // phi in radians of the lead; rate: radians per second at the drawn speed
    const fine = Math.min(...list.map(e => e.path ? e.period / (e.path.length - 1) : Infinity)), dt = Math.min(1e-3 / Math.abs(rate), fine) , h = Number.isFinite(fine) ? fine * .5 : dt
    return { kind: 'turn', es: list, lead, rpm: Math.abs(rate) * 30 / Math.PI, rate, start: 0, q: (e, f) => raw(e, f / rate), dq: (e, f) => e.type === 'spin' ? e.rpm * 6 * RAD / rate : (raw(e, f / rate + h) - raw(e, f / rate - h)) / (2 * h * rate) }
  }
  for (let i = 0; i < es.length; i++) if (find(i) === i) {
    const list = es.filter((_, j) => find(j) === i), spin = list.find(e => e.type === 'spin')
    let d = null
    if (spin) d = turn(list, spin.rpm * 6 * RAD, spin)
    else {
      const N = 240, T = list[0].period, size = e => { let a = Infinity, b = -Infinity; for (let k = 0; k <= N; k++) { const q = raw(e, T * k / N); a = Math.min(a, q); b = Math.max(b, q) } return b - a }
      const lead = list.find(rot) || list.reduce((a, b) => size(b) > size(a) ? b : a), L = Array.from({ length: N }, (_, k) => raw(lead, T * k / N)), lo = L.indexOf(Math.min(...L)), hi = L.indexOf(Math.max(...L)), a = L[lo], b = L[hi], M = 160
      // Follow the lead from one end to the other, then check that the way back retraces the same places.
      const walk = dir => { const n = ((hi - lo) * dir + N) % N, o = list.map(() => new Float64Array(M + 1)); let k = 0; for (let j = 0; j <= M; j++) { const w = a + (b - a) * j / M, at = s => T * (lo + dir * s) / N; while (k < n - 1 && raw(lead, at(k + 1)) < w) k++; let s0 = k, s1 = k + 1; if (raw(lead, at(s1)) < raw(lead, at(s0)) - 1e-6 * (b - a)) return null; for (let z = 0; z < 30; z++) { const m = (s0 + s1) / 2; if (raw(lead, at(m)) < w) s0 = m; else s1 = m } const t = at((s0 + s1) / 2); list.forEach((e, q) => { o[q][j] = raw(e, t) }) } return o }
      const jumps = list.some(e => e.path && Math.abs(e.path.at(-1) - e.path[0]) > 1e-6), A = jumps ? null : walk(1), B = jumps ? null : walk(-1)
      const same = A && B && A.every((c, q) => { const r = Math.max(...c) - Math.min(...c); return c.every((v, j) => Math.abs(v - B[q][j]) < r * .04 + 1e-9) })
      if (!same) d = turn(list, 2 * Math.PI / T, list[0])
      else {
        const start = raw(lead, 0), at = new Map(list.map((e, q) => [e, A[q]])), step = (b - a) / M, off = new Map()
        const read = (e, f) => { const x = (f - a) / step, c = at.get(e), j = Math.max(0, Math.min(M - 1, Math.floor(x))); return c[j] + (c[j + 1] - c[j]) * (x - j) } // straight on past the ends
        for (const e of list) off.set(e, raw(e, 0) - read(e, start))
        d = { kind: 'servo', es: list, lead, start, min: a, max: b, period: T, at: t => raw(lead, t), q: (e, f) => read(e, f) + off.get(e), dq: (e, f) => (read(e, f + step) - read(e, f - step)) / (2 * step) }
      }
    }
    d.wheel = spin?.wheel ? spin : null; list.forEach(e => { e.dof = dofs.length }); dofs.push(d)
  }

  // ---------- rigid bodies ----------
  // A part's joints from the frame outwards. A nut and bolt style "slide, then turn about the same line" pair is one body that
  // slides, with the turning part riding on it: only the drawing needs its spin.
  const bodies = new Map(), chainOf = n => es.filter(e => e.parts.includes(n)), id = l => l.map(e => es.indexOf(e)).join()
  const physical = c => { c = [...c]; while (c.length > 1 && rot(c.at(-1)) && c.slice(0, -1).some(s => !rot(s) && s.dof === c.at(-1).dof && Math.abs(dot(s.axis, c.at(-1).axis)) > .999)) { dofs[c.at(-1).dof].screw = true; c.pop() } return c }
  const body = c => { const k = id(c); if (!bodies.has(k)) bodies.set(k, { chain: c, parts: [], parent: null }); return bodies.get(k) }
  body([])
  for (const p of parts) { const c = chainOf(p.name); body(physical(c)).parts.push({ part: p, chain: c }) }
  for (const b of [...bodies.values()]) for (let i = 1; i < b.chain.length; i++) if (b.chain[i].dof !== b.chain[i - 1].dof) body(b.chain.slice(0, i))
  const list = [...bodies.values()].sort((a, b) => a.chain.length - b.chain.length)
  for (const b of list) if (b.chain.length) { for (let i = b.chain.length - 1; i >= 0; i--) { const q = bodies.get(id(b.chain.slice(0, i))); if (q) { b.parent = q; b.rel = b.chain.slice(i); break } } }
  return { dofs, bodies: list, mount, wheels, ground }
}
