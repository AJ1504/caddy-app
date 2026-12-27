// Live strength test in the browser. createStress() starts a worker; see the comments on each method.
// It is an estimate for a steady push or pull. It does not cover knocks, repeated use, heat, buckling, screws or how parts touch.
import { buildTree, crossings } from '../kernel/mesh.js'
import { materials, material } from './stress-materials.js'
import { layerAxis } from './stress-solver.js'
import { patch, suggest, faceOf, faces } from './stress-faces.js'
import { createJob } from './stress-job.js'
export { materials, material, patch, suggest, faces }
export const about = 'An estimate for a steady load on one part. It leaves out knocks, repeated use, heat, long-term sagging, buckling, screws and how parts touch each other. Test anything that matters for safety in real life.'

const named = (name, m) => Object.assign(Error(m), { name }), round = v => v >= 100 ? Math.round(v / 10) * 10 : v >= 10 ? Math.round(v) : Math.round(v * 10) / 10

// Colours: white, amber, deep red. Lightness always falls, so it also reads without colour vision, and all of it stands off royal blue.
const RAMP = [[0, 255, 255, 255], [0.25, 255, 236, 179], [0.5, 255, 176, 0], [0.75, 214, 69, 18], [1, 110, 6, 14]]
export function colorRamp(t) { t = t > 0 ? Math.min(1, t) : 0; let k = 1; while (RAMP[k][0] < t) k++; const a = RAMP[k - 1], b = RAMP[k], f = (t - a[0]) / (b[0] - a[0]); return [1, 2, 3].map(d => (a[d] + (b[d] - a[d]) * f) / 255) }
// What the colours mean: draw a vertex with colorRamp(stress / legend(result).max). Full red is the material's limit, or the peak if that is higher.
export function legend(r) {
  const max = r.limit, stops = [0, 0.25, 0.5, 0.75, 1].map(t => ({ t, rgb: colorRamp(t), stress: t * max, label: `${round(t * max)} MPa` }))
  return { title: 'Stress', unit: 'MPa', max, stops, low: 'Relaxed', high: `At the limit of ${r.material.label} (${round(max)} MPa)`, note: 'Stress is how hard the material is pulled or squeezed inside.' }
}

// Turns the solver's raw stresses into numbers and words a person can use. Pure and fast: also used when the force is dragged.
function judge(raw, ctx) {
  const { displacement: U, tensor: S, near, view } = raw, { mat, axis, count, force, total } = ctx, n = U.length / 3, vm = new Float32Array(n), risk = new Float32Array(n), area = view.area ??= areas(view), w = mat.yield, z = mat.across, [ax, ay, az] = axis
  let maxD = 0, top = 0, all = 0, judged = 0, raws = 0, atD = 0; const layered = mat.printed && z < w
  for (let p = 0, o = 0; p < n; p++, o += 6) {
    const a = S[o], b = S[o + 1], c = S[o + 2], xy = S[o + 3], yz = S[o + 4], zx = S[o + 5], s = vm[p] = Math.sqrt(0.5 * ((a - b) ** 2 + (b - c) ** 2 + (c - a) ** 2) + 3 * (xy * xy + yz * yz + zx * zx)); let q = s / w
    if (layered) { const x = a * ax + xy * ay + zx * az, y = xy * ax + b * ay + yz * az, t = zx * ax + yz * ay + c * az, pull = x * ax + y * ay + t * az, sh = Math.max(0, x * x + y * y + t * t - pull * pull); q = Math.max(q, Math.sqrt(Math.max(0, pull) ** 2 + 3 * sh) / z) } // pulling layers apart, or sliding them
    risk[p] = q; const d = U[p * 3] ** 2 + U[p * 3 + 1] ** 2 + U[p * 3 + 2] ** 2; if (d > maxD) { maxD = d; atD = p } all += area[p]; if (s > raws) raws = s; if (!near[p]) { judged += area[p]; if (q > top) top = q }
  }
  // Right beside a support or a small pushed spot, and at knife-sharp inner corners, the sums always spike however strong the part is.
  // So those zones are left out, and of the rest the worst 0.05% of the surface. If hardly anything is left, everything counts.
  const use = judged > 0.15 * all ? p => !near[p] : () => true; if (judged <= 0.15 * all) { judged = all; top = risk.reduce((a, b) => Math.max(a, b), 0) }
  const peak = v => { let hi = 0; for (let p = 0; p < n; p++) if (use(p) && v[p] > hi) hi = v[p]; const list = []; for (let p = 0; p < n; p++) if (use(p) && v[p] >= hi * 0.6) list.push(p); list.sort((a, b) => v[b] - v[a]); let s = 0; for (const p of list) { s += area[p]; if (s > 0.0005 * judged) return p } return list.at(-1) ?? 0 }
  const pv = peak(vm), pr = peak(risk), at = p => [view.v[p * 3], view.v[p * 3 + 1], view.v[p * 3 + 2]], maxStress = vm[pv], worst = risk[pr], safety = worst > 0 ? 1 / worst : Infinity, split = worst > 1.02 * maxStress / w, maxDisplacement = Math.sqrt(maxD)
  const out = { stage: raw.stage, displacement: U.slice(0, count * 3), stress: vm.slice(0, count), maxStress, maxStressAt: at(pv), weakestAt: at(pr), rawMaxStress: raws, maxDisplacement, maxDisplacementAt: at(atD), safety, breakForce: safety * total, failure: split ? 'layers' : 'material', limit: Math.max(w, maxStress), force, material: mat, cells: raw.cells, nodes: raw.nodes, cell: raw.cell, steps: raw.steps, reaction: raw.reaction, ms: raw.ms, view: { v: view.v, n: view.n, i: view.i, displacement: U, stress: vm, risk }, about }
  out.cellsThrough = ctx.through(out.weakestAt, raw.cell, view, pr); out.verdict = verdict(out, ctx, raw); Object.defineProperty(out, 'raw', { value: { raw, ctx }, enumerable: false }); return out
}
function areas({ v, i }) { const a = new Float32Array(v.length / 3), at = new Map(), own = new Int32Array(a.length); for (let p = 0; p < a.length; p++) { const k = v[p * 3] + ',' + v[p * 3 + 1] + ',' + v[p * 3 + 2], o = at.get(k); if (o === undefined) at.set(k, p); own[p] = o ?? p }
  for (let t = 0; t < i.length; t += 3) { const A = i[t] * 3, B = i[t + 1] * 3, C = i[t + 2] * 3, ux = v[B] - v[A], uy = v[B + 1] - v[A + 1], uz = v[B + 2] - v[A + 2], wx = v[C] - v[A], wy = v[C + 1] - v[A + 1], wz = v[C + 2] - v[A + 2], s = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 6; for (let e = 0; e < 3; e++) a[own[i[t + e]]] += s } return a }
function verdict(r, ctx, raw) {
  const s = r.safety, kg = r.breakForce / 9.81, soft = ctx.mat.soft, times = s >= 20 ? 'more than 20' : `about ${round(s)}`, move = r.maxDisplacement < 0.05 ? 'It hardly moves.' : `It moves ${round(r.maxDisplacement) || 0.1} mm at most.`, bends = r.maxDisplacement > 0.1 * ctx.size, layers = r.failure === 'layers'
  const lim = `It should give way at around ${round(r.breakForce)} N, the weight of ${kg >= 1 ? round(kg) + ' kg' : round(kg * 1000) + ' g'}.`, notes = []
  if (raw.lost) notes.push('Loose pieces that do not touch the held piece were left out.'); if (r.cellsThrough < 2.5) notes.push('The weakest spot is very thin, so treat these numbers as rough.')
  const end = [move, ...notes].join(' ')
  if (s < 1) return { level: 'bad', title: soft ? 'Stretches too far' : layers ? 'Layers would split' : 'Would break', detail: `${soft ? 'This push stretches it more than it can take.' : layers ? 'This push pulls the printed layers apart. Turn the part on the bed so the layers run along the arm, or make it thicker.' : 'This push is more than the material can take. Make the red area thicker, or round its inner corner.'} ${lim} ${end}` }
  if (s < 2) return { level: 'warn', title: 'Close to its limit', detail: `It holds, but only ${times} times this force would ${layers ? 'split the layers' : soft ? 'overstretch it' : 'break it'}. Aim for 2 or more, because real prints vary. ${lim} ${end}` }
  if (bends) return { level: 'warn', title: 'Strong enough, but bends a lot', detail: `It could take ${times} times this force, but it bends so far that this simple estimate gets loose. Make it thicker if it should stay stiff. ${end}` }
  return { level: 'ok', title: 'Strong enough', detail: `It could take ${times} times this force. ${s < 20 ? lim + ' ' : ''}${end}` }
}

// inline: run without a worker (node tests).
export function createStress({ inline = typeof Worker === 'undefined' } = {}) {
  let worker = null, job = null, part = null, tree = null, n = 0, closed = false; const wait = new Map()
  const hear = m => { const j = wait.get(m.n); if (!j) return; if (m.progress !== undefined) return j.step?.(m); wait.delete(m.n); if (m.error) j.no(named(m.error.name, m.error.message)); else j.yes(m.value) }
  const give = p => ({ v: p.v, n: p.n, i: p.i, box: { size: [...p.box.size] } })
  function post(m) {
    if (inline) { job ??= createJob(hear); return void job(m) }
    if (!worker) { worker = new Worker(new URL('./stress-worker.js', import.meta.url), { type: 'module' }); worker.onmessage = e => hear(e.data); worker.onerror = e => { e.preventDefault?.(); worker?.terminate(); worker = null; for (const [k, j] of wait) { wait.delete(k); j.no(named('Crashed', 'The strength test stopped working on this device. Try again.')) } }; if (m.op !== 'load' && part) worker.postMessage({ op: 'load', part: give(part) }) }
    worker.postMessage(m)
  }
  const drop = why => { for (const [k, j] of wait) { wait.delete(k); j.no(named('Stopped', why)) } }
  const ask = (op, setup, step) => { drop('Stopped, because something newer was asked for.'); return new Promise((yes, no) => { wait.set(++n, { yes, no, step }); post({ op, n, setup }) }) }
  // {face} or {triangles}: that whole face. {point, radius}: the part of the tapped face within the radius. {point} alone: the whole tapped face.
  const place = (s, what) => {
    let f = s.face?.triangles || s.triangles; if (!f && Number.isInteger(s.face)) f = faceOf(part, s.face).triangles
    if (!f) { if (!(s.point?.length === 3)) throw named('BadSetup', `Tap where the part is ${what}.`); f = patch(part, s.point, s.normal).triangles }
    return { triangles: Uint32Array.from(f), point: s.point ? [...s.point] : null, radius: s.radius > 0 && s.point ? +s.radius : 0 }
  }
  const through = (at, cell, view, p) => { tree ??= buildTree(part); const d = [0, 1, 2].map(k => -view.n[p * 3 + k]); if (!Math.hypot(...d)) return 9; const c = crossings(tree, ...at.map((q, k) => q + d[k] * 0.01 + 1e-4 * (k + 1)), ...d); const e = c.find(q => q[1] > 0); return e ? Math.round(e[0] / cell * 10) / 10 : 9 }
  const setupOf = ({ fixed, loads, material: m, target, nodes }) => {
    if (closed) throw named('Stopped', 'The strength test was closed.'); if (!part) throw named('BadSetup', 'Load a part first.')
    if (!fixed?.length) throw named('BadSetup', 'Tap where the part is held first.'); if (!loads?.length) throw named('BadSetup', 'Tap where the part is pushed first.')
    const mat = material(m), F = loads.map(l => l.force?.map(Number)); for (const f of F) if (!(f?.length === 3 && f.every(Number.isFinite))) throw named('BadSetup', 'The push needs a direction and a size.')
    if (!F.some(f => Math.hypot(...f) > 0)) throw named('BadSetup', 'The push is zero. Drag the arrow to give it some force.')
    const ctx = { mat, axis: layerAxis(part.flip), count: part.v.length / 3, force: [0, 1, 2].map(d => F.reduce((s, f) => s + f[d], 0)), total: F.reduce((s, f) => s + Math.hypot(...f), 0), size: Math.max(...part.box.size), through }
    return { ctx, setup: { fixed: fixed.map(f => place(f, 'held')), loads: loads.map((l, i) => ({ ...place(l, 'pushed'), force: F[i] })), material: mat, target, nodes } }
  }

  return {
    materials, suggest: p => suggest(p || part), patch: (p, point, normal) => patch(p || part, point, normal), colorRamp, legend, about,
    load(p) { drop('Another part was loaded.'); part = p; tree = null; post({ op: 'load', part: give(p) }) },
    // onProgress({progress 0..1, stage, result?}): result is the quick answer, once. Resolves with the fine one.
    // Changing only the force or where it pushes keeps the grid, so it is much faster the second time.
    async solve({ onProgress, ...o }) {
      const { ctx, setup } = setupOf(o); let view = null; const mine = part
      const done = v => { v.view ? view = v.view : v.view = view ??= mine.stressView; mine.stressView === v.view || Object.defineProperty(mine, 'stressView', { value: v.view, writable: true, configurable: true, enumerable: false }); const r = judge(v, ctx); Object.defineProperty(r, 'setup', { value: setup, enumerable: false }); return r }
      return done(await ask('solve', setup, m => onProgress?.({ progress: m.progress, stage: m.progress < 0.15 ? 'quick' : 'fine', ...(m.value ? { result: done(m.value) } : {}) })))
    },
    // Same direction, other size: no new solve. factor 2 is twice the force, -1 pulls instead of pushes.
    scale(r, factor) {
      const { raw, ctx } = r.raw, k = +factor, times = a => a.map(v => v * k); if (!Number.isFinite(k)) return r
      const o = judge({ ...raw, displacement: times(raw.displacement), tensor: times(raw.tensor), reaction: times(raw.reaction) }, { ...ctx, force: times(ctx.force), total: ctx.total * Math.abs(k) }); Object.defineProperty(o, 'setup', { value: { ...r.setup, loads: r.setup.loads.map(l => ({ ...l, force: times(l.force) })) }, enumerable: false }); return o
    },
    // After a fine result: works out the same spot pushed along x, y and z, then gives back aim(force) -> result, instant for any direction and size.
    async follow(r, index = 0, onProgress) {
      const { loads } = r.setup, u = await ask('units', { loads, index }, m => onProgress?.({ progress: m.progress })), { raw, ctx } = r.raw, rest = loads.filter((_, i) => i !== index), other = [0, 1, 2].map(d => rest.reduce((s, l) => s + l.force[d], 0)), far = rest.reduce((s, l) => s + Math.hypot(...l.force), 0)
      const mix = (key, f) => { const [a, b, c, e] = u.map(q => q[key]), o = new Float32Array(a.length); for (let i = 0; i < o.length; i++) o[i] = f[0] * a[i] + f[1] * b[i] + f[2] * c[i] + (e ? e[i] : 0); return o }
      return force => { const f = force.map(Number), sum = f.map((v, d) => v + other[d]), o = judge({ ...raw, displacement: mix('displacement', f), tensor: mix('tensor', f), reaction: sum.map(v => -v) }, { ...ctx, force: sum, total: far + Math.hypot(...f) }); Object.defineProperty(o, 'setup', { value: { ...r.setup, loads: loads.map((l, i) => i === index ? { ...l, force: f } : l) }, enumerable: false }); return o }
    },
    stop() { drop('Stopped.'); if (worker || job) post({ op: 'stop' }) },
    dispose() { closed = true; drop('The strength test was closed.'); if (job) job({ op: 'stop' }); worker?.terminate(); worker = job = null },
  }
}
