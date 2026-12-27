// The heavy half of the stress test: a quick answer, then a fine one, then others on the same grid almost for free.
import * as S from './stress-solver.js'
const QUICK = 3000, MOST = 50000, LEAST = 9000
export function createJob(send) {
  const kept = new Map(); let run = 0, part = null, P = null, last = null, speed = 0, chan = null
  const pause = () => new Promise(ok => { if (typeof MessageChannel === 'undefined') return setTimeout(ok); chan ??= new MessageChannel(); chan.port1.onmessage = () => { chan.port1.unref?.(); ok() }; chan.port1.ref?.(); chan.port2.postMessage(0) })
  // Let messages in now and then, so that a new force or a stop is heard at once.
  const ticker = me => { let t = performance.now(); return async () => { if (performance.now() - t > 40) { await pause(); t = performance.now() } if (me !== run) throw S.named('Stopped', 'Stopped, because something newer was asked for.') } }
  const view = h => { const key = Math.round(h * 100); if (kept.get('view')?.key !== key) kept.set('view', { key, fresh: true, ...S.finer(part, h) }); return kept.get('view') }
  const fields = (sys, x, V, all) => { const f = S.read(sys, x, V.v); if (all) f.near = S.near(sys, V.v); return f }

  async function answer(sys, loads, tick, step) {
    const b = S.loadVector(sys, loads), { x, it } = await S.solve(sys.Ls, b, { past: sys.past, tick, onStep: step }); if (it || !sys.past.length) S.remember(sys.Ls, sys.past, x, b)
    return { x, it }
  }
  // The highest stress away from supports, and whether a closer look already covers it.
  async function sharpen(sys, x, V, f, tick, grow) {
    sys.zones ??= []
    for (let done = 0; ;) {
      while (done < sys.zones.length) { const z = sys.zones[done++]; S.overlay(sys, z, await S.look(sys, z, x, tick), V.v, f.tensor) }
      let top = 0, at = -1; for (let p = 0, o = 0; p < V.v.length / 3; p++, o += 6) { if (f.near?.[p]) continue; const s = f.tensor, q = (s[o] - s[o + 1]) ** 2 + (s[o + 1] - s[o + 2]) ** 2 + (s[o + 2] - s[o]) ** 2 + 6 * (s[o + 3] ** 2 + s[o + 4] ** 2 + s[o + 5] ** 2); if (q > top) { top = q; at = p } }
      if (!grow-- || at < 0) return; const p = [V.v[at * 3], V.v[at * 3 + 1], V.v[at * 3 + 2]], g = sys.P.R.map(r => r[0] * p[0] + r[1] * p[1] + r[2] * p[2]); if (sys.zones.length > 3 || sys.zones.some(z => Math.max(...g.map((v, d) => Math.abs(v - z.at[d]))) < 0.4 * z.R)) return
      const z = await S.closer(sys, p, tick); if (!z) return; sys.zones.push(z)
    }
  }
  async function pack(sys, x, it, stage, t0, tick) {
    const V = view(Math.max(...P.size) / 40), f = fields(sys, x, V, true); if (stage === 'fine') await sharpen(sys, x, V, f, tick, it ? 2 : 0); const out = { stage, ...f, cells: sys.L.act.length, nodes: sys.L.N, cell: Math.min(...sys.L.H), steps: it, reaction: S.reactions(sys, x), lost: sys.lost, ms: performance.now() - t0 }
    if (V.fresh || stage === 'quick') { out.view = { v: V.v.slice(), n: V.n.slice(), i: V.i.slice() }; V.fresh = false } else out.view = null
    return out
  }
  async function solve(n, { fixed, loads, material, target = 4000, nodes }) {
    const me = ++run, tick = ticker(me), t0 = performance.now(), key = JSON.stringify([fixed.map(f => [f.point, f.radius, f.triangles && Array.from(f.triangles)]), material, nodes])
    if (!part) throw S.named('BadSetup', 'Load a part first.')
    P ??= S.prepare(part); const say = (progress, more) => send({ n, progress, ...more })
    if (last?.key !== key) {
      last = null; const h0 = S.sizeFor(P, QUICK), cost = performance.now(); let sys = await S.system(P, h0, material, fixed, tick); say(0.05)
      let a = await answer(sys, loads, tick); const spent = performance.now() - cost, q = await pack(sys, a.x, a.it, 'quick', t0); say(0.15, { value: q })
      speed = speed ? Math.min(speed, spent / sys.L.N) : spent / sys.L.N // the first run is slow while the browser warms up, so this errs on the safe side
      const want = nodes || Math.max(LEAST, Math.min(MOST, target / speed / 1.3)), h = S.sizeFor(P, want)
      if (h > h0 * 0.9) { last = { key, sys } } else { sys = null; await tick(); sys = await S.system(P, h, material, fixed, tick); say(0.4); last = { key, sys } }
    }
    const { sys } = last, { x, it } = await answer(sys, loads, tick, f => say(0.4 + 0.5 * f)), out = await pack(sys, x, it, 'fine', t0, tick); return out
  }
  // The same place pushed 1 N along x, y and z. Any direction is a mix of these three.
  async function units(n, { loads, index }) {
    const me = ++run, tick = ticker(me); if (!last) throw S.named('BadSetup', 'Test the part first.')
    const { sys } = last, V = view(Math.max(...P.size) / 40), out = []; for (let d = 0; d < 3; d++) { const force = [0, 0, 0]; force[d] = 1; const { x } = await answer(sys, [{ ...loads[index], force }], tick, f => send({ n, progress: (d + f) / 3 })); const f = fields(sys, x, V); await sharpen(sys, x, V, f, tick, 0); out.push(f) }
    const rest = loads.filter((_, i) => i !== index); if (rest.length) { const { x } = await answer(sys, rest, tick), f = fields(sys, x, V); await sharpen(sys, x, V, f, tick, 0); out.push(f) } return out
  }
  return async m => {
    if (m.op === 'stop') { run++; return }
    if (m.op === 'load') { run++; part = m.part; P = null; last = null; kept.clear(); return }
    try { const value = await (m.op === 'units' ? units : solve)(m.n, m.setup); send({ n: m.n, done: true, value }) } catch (e) { if (e.name !== 'Stopped') last = last?.sys ? last : null; send({ n: m.n, error: { name: e.name, message: e instanceof RangeError ? 'This device ran out of room for the test. Close other tabs and try again.' : e.message } }) }
  }
}
