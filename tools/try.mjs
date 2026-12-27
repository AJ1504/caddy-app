// Builds every starter design at its defaults and at the edges of every slider.
// node tools/try.mjs [ids] [--quick]   Fails on errors, clashes (also while moving), warnings, loose pieces and bad step names.
import fs from 'node:fs'
import { boot } from './oc.mjs'
import { check } from '../src/kernel/checks.js'
import { poseAt } from '../src/kernel/motion.js'
import { buildTree, probeOverlap } from '../src/kernel/mesh.js'
import { designs } from '../src/designs/index.js'
// A motor is one part, so its drawn shaft can't turn with the wheel it drives.
const DRIVES = ['Left motor / Left wheel', 'Right motor / Right wheel']
const args = process.argv.slice(2), quick = args.includes('--quick'), only = args.find(a => !a.startsWith('--'))?.split(',')
// CPU time of this thread, so a busy machine doesn't spoil the numbers.
const cpu = () => { try { return +fs.readFileSync(`/proc/self/task/${process.pid}/schedstat`, 'utf8').split(' ')[0] / 1e6 } catch { return performance.now() } }
const core = await boot(); let bad = 0
const fail = (...a) => { bad++; console.log('  FAIL', ...a) }
const moved = (m, M) => { const v = new Float32Array(m.v.length); for (let i = 0; i < v.length; i += 3) for (let r = 0; r < 3; r++) v[i + r] = M[r] * m.v[i] + M[4 + r] * m.v[i + 1] + M[8 + r] * m.v[i + 2] + M[12 + r]; return { v, i: m.i } }
function sweep(meshes, motion, n = 16) { // the same overlap probe, posed at moments through the motion
  const names = new Set(motion.flatMap(m => m.parts)), span = Math.max(...motion.map(m => m.type === 'spin' ? 60 / Math.abs(m.rpm) : m.path && m.period > 8 ? m.period / Math.round(m.period / 5) : m.period)), found = new Map()
  const still = new Map(meshes.map(m => [m.name, buildTree(m)]))
  for (let k = 0; k <= n; k++) {
    const P = poseAt(motion, span * k / n), tree = new Map(meshes.map(m => [m.name, P[m.name] ? buildTree(moved(m, P[m.name])) : still.get(m.name)]))
    for (let i = 0; i < meshes.length; i++) for (let j = i + 1; j < meshes.length; j++) {
      const a = meshes[i].name, b = meshes[j].name; if ((!names.has(a) && !names.has(b)) || DRIVES.includes(a + ' / ' + b)) continue
      const q = probeOverlap(tree.get(a), tree.get(b), { depth: 0.12, cells: 34 }); if (q > (found.get(a + ' / ' + b)?.[0] || 0)) found.set(a + ' / ' + b, [+q.toFixed(2), k])
    }
  }
  return [...found]
}
for (const { id, name, blurb, load } of designs) {
  if (only && !only.includes(id)) continue
  const d = (await load()).default, base = Object.fromEntries(d.params.map(p => [p.key, p.value])); console.log(id)
  if (d.id !== id || d.name !== name || d.blurb !== blurb) fail('index.js does not match', id)
  for (const p of d.params) if (!(p.min <= p.value && p.value <= p.max && p.step > 0)) fail('bad slider', p.key)
  const all = f => Object.fromEntries(d.params.map(p => [p.key, f(p)]))
  const sets = [['default', base], ...(quick ? [] : d.params.flatMap(p => [[p.key + ' min', { ...base, [p.key]: p.min }], [p.key + ' max', { ...base, [p.key]: p.max }]])), ['all min', all(p => p.min)], ['all max', all(p => p.max)]]
  for (const [n, P] of sets) {
    const t = cpu()
    try {
      const r = core.run(d.code, P), m = r.parts.map(p => core.meshPart(p)), ms = Math.round(cpu() - t), c = core.clashes(r.parts, m), k = check(m, { clashes: c }), issues = k.items.filter(i => i.level !== 'ok')
      console.log(' ', n.padEnd(12), (ms + 'ms').padStart(7), k.filament.grams + 'g', r.warnings.join('; '), issues.map(i => `[${i.level}] ${i.title}: ${i.detail}`).join(' '))
      if (c.length) fail(n, 'clash', JSON.stringify(c))
      if (n === 'default' && (r.warnings.length || issues.length)) fail('defaults must be clean')
      if (issues.some(i => i.level === 'bad')) fail(n, 'bad check')
      for (const q of m) if (q.kind === 'print' && q.solids > 1) fail(n, q.name, 'is in', q.solids, 'pieces')
      if (r.motion.length && /default|all/.test(n)) { const s = sweep(m, r.motion); if (s.length) fail(n, 'hits while moving', JSON.stringify(s)) }
      if (n === 'default') {
        const names = new Set(m.map(p => p.name)), added = d.steps.flatMap(s => s.add)
        for (const a of [...added, ...d.use.flatMap(u => u.look || [])]) if (!names.has(a)) fail('unknown part in steps or use:', a)
        for (const a of names) if (added.filter(x => x === a).length !== 1) fail('part must be added in exactly one step:', a)
      }
    } catch (e) { fail(n, e.message || e) }
  }
}
console.log(bad ? `${bad} problems` : 'all good'); process.exit(bad ? 1 : 0)
