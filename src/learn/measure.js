// Reads facts for the lessons off the real geometry and motion, never off part names alone.
import { crossings } from '../kernel/mesh.js'
import { amountAt, poseAt } from '../kernel/motion.js'
import { treeOf, weigh, weighAll } from '../sim/physics-shape.js'

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => a.map((q, i) => q - b[i]), unit = a => { const l = Math.hypot(...a) || 1; return a.map(q => q / l) }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const frame = z => { const u = unit(cross(z, Math.abs(z[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])); return [u, cross(z, u)] }
export const axisGap = (a, b) => { const z = unit(a.axis), d = sub(b.at, a.at), o = dot(d, z); return Math.hypot(...d.map((q, i) => q - z[i] * o)) } // between parallel axles
export const parallel = (a, b) => Math.abs(dot(unit(a.axis), unit(b.axis))) > 0.9999

// Counts teeth: points right at the outer rim fall into evenly spaced groups on a gear, and don't on anything else.
export function gearOf(part, m) {
  const z = unit(m.axis), [u, w] = frame(z), P = []; let R = 0
  for (let i = 0; i < part.v.length; i += 3) { const d = sub([part.v[i], part.v[i + 1], part.v[i + 2]], m.at), x = dot(d, u), y = dot(d, w), r = Math.hypot(x, y); P.push([r, Math.atan2(y, x)]); if (r > R) R = r }
  const a = P.filter(p => p[0] > R - 0.01).map(p => p[1]).sort((p, q) => p - q); if (a.length < 16) return null
  const gaps = a.map((q, i) => (i ? q - a[i - 1] : q + 2 * Math.PI - a.at(-1))), big = Math.max(...gaps), wide = gaps.filter(g => g > big * 0.6), n = wide.length
  if (n < 8 || n > 400 || Math.min(...wide) < big * 0.97) return null
  const gap = big * n / (2 * Math.PI); return gap > 0.45 && gap < 0.97 ? { teeth: n, tip: R, module: 2 * R / (n + 2) } : null // tooth tips cover less than half the rim
}
// Two spinning gears that really mesh: same module, right distance, and speeds that agree with the teeth
export function gearPair(parts, motion) {
  const spins = motion.filter(m => m.type === 'spin' && m.rpm), G = spins.map(m => { for (const n of m.parts) { const p = parts.find(q => q.name === n), g = p && gearOf(p, m); if (g) return { ...g, m, part: p } } return null })
  for (let i = 0; i < G.length; i++) for (let j = i + 1; j < G.length; j++) {
    let a = G[i], b = G[j]; if (!a || !b || !parallel(a.m, b.m)) continue; if (Math.abs(a.m.rpm) < Math.abs(b.m.rpm)) [a, b] = [b, a]
    const c = axisGap(a.m, b.m), mod = (a.module + b.module) / 2, sign = Math.sign(dot(a.m.axis, b.m.axis)) * a.m.rpm * b.m.rpm
    if (Math.abs(a.module / b.module - 1) < 0.02 && Math.abs(c - mod * (a.teeth + b.teeth) / 2) < 0.35 * mod && sign < 0 && Math.abs(a.m.rpm / b.m.rpm / (b.teeth / a.teeth)) > 0.98 && Math.abs(a.m.rpm / b.m.rpm / (b.teeth / a.teeth)) < 1.02) return { a, b, centre: c, module: Math.round(mod * 100) / 100 }
  }
  return null
}
const floorOf = parts => Math.min(...parts.map(p => p.box.min[2]))
const reach = (part, m) => { const z = unit(m.axis); let R = 0; for (let i = 0; i < part.v.length; i += 3) { const d = sub([part.v[i], part.v[i + 1], part.v[i + 2]], m.at), o = dot(d, z); R = Math.max(R, Math.hypot(d[0] - z[0] * o, d[1] - z[1] * o, d[2] - z[2] * o)) } return R }
// Wheels: things that spin on a level axle and touch the ground
export function wheels(parts, motion) {
  const lo = floorOf(parts), out = []
  for (const m of motion) { if (m.type !== 'spin' || Math.abs(unit(m.axis)[2]) > 0.02) continue
    const own = m.parts.map(n => parts.find(p => p.name === n)).filter(Boolean), low = own.find(p => p.box.min[2] < lo + 1); if (!low) continue
    const R = reach(low, m), z = unit(m.axis), mid = low.box.min.map((q, i) => (q + low.box.max[i]) / 2); if (Math.abs(m.at[2] - R - lo) > 1) continue; out.push({ part: low, m, d: 2 * R, side: dot(mid, z), at: mid }) }
  return out
}
function hull(p) { p = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]); const half = l => { const o = []; for (const q of l) { while (o.length > 1 && (o.at(-1)[0] - o.at(-2)[0]) * (q[1] - o.at(-2)[1]) - (o.at(-1)[1] - o.at(-2)[1]) * (q[0] - o.at(-2)[0]) <= 1e-9) o.pop(); o.push(q) } o.pop(); return o }; return [...half(p), ...half([...p].reverse())] }
// Weight, balance point, what touches the ground, and the edge it would fall over first
export function balance(parts) {
  const all = weighAll(parts.map(weigh)), lo = floorOf(parts), touch = []; for (const p of parts) if (p.box.min[2] < lo + 0.3) for (let i = 0; i < p.v.length; i += 3) if (p.v[i + 2] < lo + 0.3) touch.push([p.v[i], p.v[i + 1]])
  const H = hull(touch), [x, y, z] = all.com, height = z - lo; if (H.length < 3 || !(height > 0)) return null; let first = null
  for (let i = 0; i < H.length; i++) { const a = H[i], b = H[(i + 1) % H.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.5) continue; const n = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l], d = (a[0] - x) * n[0] + (a[1] - y) * n[1]; if (!first || d < first.d) first = { d, n, edge: a[0] * n[0] + a[1] * n[1] } }
  if (!first || first.d <= 0) return null
  const side = parts.map(p => { const q = []; for (let i = 0; i < p.v.length; i += 3) q.push([p.v[i] * first.n[0] + p.v[i + 1] * first.n[1] - first.edge, p.v[i + 2] - lo]); return { color: p.color, area: p.box.size[1] * p.box.size[2], pts: hull(q) } })
  return { mass: all.mass, com: all.com, height, inside: first.d, dir: first.n, side }
}
// Loose fit between a turning part and what it turns on (or in): cast rays out from the axle
export function runningGap(parts, motion) {
  let best = null
  for (const m of motion) { if (m.type === 'slide') continue
    const z = unit(m.axis), [u, w] = frame(z), own = parts.filter(p => m.parts.includes(p.name) && p.kind !== 'bought'), rest = parts.filter(p => !motion.some(q => q.parts.includes(p.name)) && p.kind !== 'bought')
    for (const a of own) for (const b of rest) for (const [inner, outer] of [[b, a], [a, b]]) {
      const s = p => { const c = [0, 1].map(k => p.box[k ? 'max' : 'min']), v = [0, 1, 2, 3, 4, 5, 6, 7].map(i => dot([c[i & 1][0], c[i >> 1 & 1][1], c[i >> 2][2]].map((q, k) => q - m.at[k]), z)); return [Math.min(...v), Math.max(...v)] }, A = s(a), B = s(b), lo = Math.max(A[0], B[0]), hi = Math.min(A[1], B[1]); if (hi - lo < 0.5) continue
      const found = []; let n = 0
      for (let i = 0; i < 24; i++) { const t = lo + (hi - lo) * (i + 0.5) / 24, o = m.at.map((q, k) => q + z[k] * t), g = []
        for (const an of [0.31, 1.9, 3.37, 5.03]) { const d = u.map((q, k) => q * Math.cos(an) + w[k] * Math.sin(an)), p = crossings(treeOf(inner), ...o, ...d), q = crossings(treeOf(outer), ...o, ...d)[0]; if (!q || q[1] > 0) break; const last = p.filter(x => x[0] < q[0]).at(-1); if (last && last[1] > 0) g.push([last[0], q[0]]) }
        if (g.length === 4 && g.every(q => Math.abs(q[0] - g[0][0]) < 0.06 && Math.abs(q[1] - g[0][1]) < 0.06)) { n++; found.push([Math.max(...g.map(q => q[0])), Math.max(...g.map(q => q[1]))]) } }
      if (!found.length) continue; found.sort((p, q) => (p[1] - p[0]) - (q[1] - q[0])); const [r1, r2] = found[0], gap = r2 - r1, same = found.filter(q => Math.abs(q[0] - r1) < 0.1 && Math.abs(q[1] - r2) < 0.1).length; if (gap < 0.03 || gap > 1.2) continue
      const f = { inner, outer, shaft: 2 * r1, hole: 2 * r2, gap, length: (hi - lo) * same / 24, moving: a }; if (!best || f.length / f.shaft > best.length / best.shaft) best = f
    } }
  return best
}
// A wheel that moves in steps while its driver turns steadily. Checked against the maths of a Geneva drive.
export function stepper(motion) {
  for (const w of motion) { if (w.type !== 'swing' || !w.path || w.path.length < 20) continue; const total = Math.abs(w.path.at(-1) - w.path[0]); if (total < 359 || total > 361) continue
    const still = w.path.slice(1).filter((q, i) => Math.abs(q - w.path[i]) < 1e-6).length / (w.path.length - 1); if (still < 0.15) continue
    let steps = 0, was = true; w.path.slice(1).forEach((q, i) => { const s = Math.abs(q - w.path[i]) < 1e-6; if (was && !s) steps++; was = s })
    const d = motion.find(m => m.type === 'spin' && parallel(m, w) && Math.abs(w.period * Math.abs(m.rpm) / 60 - steps) < 0.02); if (!d || steps < 3) continue
    if (Math.abs(1 - still - (0.5 - 1 / steps)) < 0.04) return { steps, driver: d, wheel: w, centre: axisGap(d, w) } }
  return null
}
// A part that turns and moves along the same axis in step: a screw. Returns mm per turn.
export function screwOf(motion) {
  for (const s of motion) if (s.type === 'slide') for (const t of motion) if (t.type === 'swing' && t.period === s.period && parallel(s, t) && t.parts.some(n => s.parts.includes(n))) { const k = [0.13, 0.27, 0.41].map(q => [amountAt(s, q * s.period), amountAt(t, q * s.period)]).filter(q => Math.abs(q[1]) > 20).map(q => Math.abs(q[0] / q[1] * 360)); if (k.length > 1 && Math.max(...k) - Math.min(...k) < 0.02 * k[0]) return { pitch: k[0], parts: [...new Set([...t.parts, ...s.parts])], turning: t.parts[0], riding: s.parts.find(n => !t.parts.includes(n)), travel: Math.max(...Array.from({ length: 41 }, (_, i) => Math.abs(amountAt(s, i / 40 * s.period)))) } }
  return null
}
const beats = m => m.path ? m.path.length - 1 : 48
// A gripper: a swinging servo arm and two jaws that close on each other. Force from work in = work out, step by step.
export function grip(parts, motion) {
  const drive = motion.find(m => m.type === 'swing' && m.parts.some(n => /servo|horn/i.test(n))), jaws = parts.filter(p => p.kind !== 'bought' && /finger|jaw|claw/i.test(p.name) && motion.some(m => m.parts.includes(p.name))); if (!drive || jaws.length !== 2) return null
  const n = Math.max(...motion.filter(m => jaws.some(j => m.parts.includes(j.name))).map(beats)), T = drive.period, mid = jaws.map(j => j.box.min.map((q, i) => (q + j.box.max[i]) / 2)), at = t => { const P = poseAt(motion, t), q = jaws.map((j, i) => { const M = P[j.name], c = mid[i]; return [0, 1, 2].map(r => M[r] * c[0] + M[4 + r] * c[1] + M[8 + r] * c[2] + M[12 + r]) }); return { q, a: amountAt(drive, t) } }
  const S = Array.from({ length: n + 1 }, (_, i) => at(i / n * T * 0.99999999)), line = unit(sub(mid[0], mid[1])), gap = s => Math.abs(dot(sub(s.q[0], s.q[1]), line)), out = []; const least = Math.min(...S.map(gap))
  for (let i = 0; i < n; i++) { const da = Math.abs(S[i + 1].a - S[i].a) * Math.PI / 180, dg = Math.abs(gap(S[i + 1]) - gap(S[i])); if (dg > 0.02 && da > 1e-5) out.push({ open: (gap(S[i]) + gap(S[i + 1])) / 2 - least, arm: dg / da }) } // arm: mm of closing per radian of servo
  if (out.length < 4) return null; out.sort((a, b) => a.open - b.open); return { samples: out, jaws, drive, sweep: 2 * Math.max(...S.map(s => Math.abs(s.a))), range: Math.max(...S.map(gap)) - least }
}
// Two equal arms that swing together and carry a part that never turns: a parallelogram.
export function parallelogram(parts, motion) {
  const sw = motion.filter(m => m.type === 'swing' && !m.path && m.amount)
  for (let i = 0; i < sw.length; i++) for (let j = i + 1; j < sw.length; j++) { const a = sw[i], b = sw[j]; if (!parallel(a, b) || Math.abs(a.amount - b.amount) > 1e-6 || a.period !== b.period || (a.phase || 0) !== (b.phase || 0) || axisGap(a, b) < 3) continue
    for (const p of parts) { if (p.kind === 'bought' || !motion.some(m => m.parts.includes(p.name)) || motion.some(m => m.type !== 'slide' && m.parts.includes(p.name))) continue
      const pos = t => { const M = poseAt(motion, t)[p.name]; return [M[12], M[13], M[14]] }, L = [[0, 6], [0, 12], [3, 12]].map(([s, e]) => { const A = pos(a.period * s / 48), B = pos(a.period * e / 48), da = Math.abs(amountAt(a, a.period * s / 48) - amountAt(a, a.period * e / 48)) * Math.PI / 180; return Math.hypot(...sub(A, B)) / (2 * Math.sin(da / 2)) })
      if (L[0] > 3 && Math.max(...L) - Math.min(...L) < 0.01 * L[0]) return { part: p, arms: [a, b], link: L[0], base: axisGap(a, b), swing: Math.abs(a.amount) } } }
  return null
}
// A handle you turn by hand: how far its grip is from the axle
export function crankOf(parts, motion) {
  for (const m of motion) { if (m.type !== 'spin') continue; const p = parts.find(q => m.parts.includes(q.name) && /handle|crank/i.test(q.name)); if (!p) continue
    const z = unit(m.axis); let hi = -Infinity; const t = i => dot([p.v[i], p.v[i + 1], p.v[i + 2]], z); for (let i = 0; i < p.v.length; i += 3) hi = Math.max(hi, t(i)); const lo = [Infinity, Infinity, Infinity], up = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < p.v.length; i += 3) if (t(i) > hi - 1) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.v[i + k]); up[k] = Math.max(up[k], p.v[i + k]) }
    const c = lo.map((q, k) => (q + up[k]) / 2), d = sub(c, m.at), o = dot(d, z), r = Math.hypot(...d.map((q, i) => q - z[i] * o)); if (r > 6) return { part: p, m, r } }
  return null
}
// Two still parts, one inside the other, such as a lid's lip in a case: the gap to the wall, per side
export function nestGap(a, b) {
  const lo = Math.max(a.box.min[2], b.box.min[2]), hi = Math.min(a.box.max[2], b.box.max[2]); if (hi - lo < 0.5) return null
  const c = [0, 1].map(i => (a.box.min[i] + a.box.max[i]) / 2), got = []
  for (let i = 0; i < 12; i++) for (const d of [[1, 0.001, 0], [-1, 0.001, 0], [0.001, 1, 0], [0.001, -1, 0]]) { const o = [c[0] + 0.13, c[1] + 0.17, lo + (hi - lo) * (i + 0.5) / 12], p = crossings(treeOf(a), ...o, ...d), q = crossings(treeOf(b), ...o, ...d)[0], out = p.filter(x => x[1] > 0 && q && x[0] < q[0]).at(-1); if (q && q[1] < 0 && out && q[0] - out[0] < 1.5) got.push(q[0] - out[0]) }
  if (got.length < 8) return null; got.sort((x, y) => x - y); return { gap: got[got.length >> 1], length: hi - lo }
}
