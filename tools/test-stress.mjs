// The strength test against textbook answers, with the numbers printed. node tools/test-stress.mjs   (--quick skips the shelf of designs)
import { createStress, material, colorRamp, legend, patch, suggest } from '../src/sim/stress.js'
import { layerAxis, prepare, system, loadVector, solve as raw, read } from '../src/sim/stress-solver.js'
import { coreStiffness } from '../src/sim/stress-materials.js'
import { faces, topology } from '../src/sim/stress-faces.js'
import { FLIPS } from '../src/kernel/print.js'
let bad = 0, n = 0; const PI = Math.PI, E = 3250, nu = 0.35, G = E / 2 / (1 + nu), solid = { id: 'PLA', infill: 100 }
const ok = (what, yes, more = '') => { n++; if (!yes) { bad++; console.log('  FAIL', what, more) } }
const near = (what, got, want, tol) => { const off = (got / want - 1) * 100; console.log(`  ${Math.abs(off) <= tol ? 'ok  ' : 'FAIL'} ${what.padEnd(46)} got ${got.toPrecision(4).padStart(9)}  theory ${want.toPrecision(4).padStart(9)}  off ${off.toFixed(1).padStart(5)}%  (allowed ${tol}%)`); n++; if (Math.abs(off) > tol) bad++ }
const fails = async (what, fn, name, re) => { n++; try { await fn(); bad++; console.log('  FAIL', what, 'did not fail') } catch (e) { const good = e.name === name && re.test(e.message); if (!good) bad++; console.log(`  ${good ? 'ok  ' : 'FAIL'} ${what}: ${e.name}: ${e.message}`) } }

// ---- shapes made by hand, so theory is tested without the CAD engine
function part(tris, { turn, flip } = {}) { // tris: list of [a,b,c] points, outside anticlockwise
  const v = [], nn = [], i = []; for (let t of tris) { if (turn) t = t.map(turn); const [a, b, c] = t, u = b.map((q, d) => q - a[d]), w = c.map((q, d) => q - a[d]), x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...x) || 1; for (const p of t) { i.push(v.length / 3); v.push(...p); nn.push(...x.map(q => q / l)) } }
  const V = Float32Array.from(v), lo = [0, 1, 2].map(d => Math.min(...V.filter((_, k) => k % 3 === d))), hi = [0, 1, 2].map(d => Math.max(...V.filter((_, k) => k % 3 === d)))
  return { name: 'test', v: V, n: Float32Array.from(nn), i: Uint32Array.from(i), box: { min: lo, max: hi, size: hi.map((h, d) => h - lo[d]) }, flip }
}
// A flat outline (anticlockwise) with an optional round hole, pushed up along z
function prism(rings, h) { const out = [], [o, i] = rings, m = o.length; for (let k = 0; k < m; k++) { const a = o[k], b = o[(k + 1) % m]; out.push([[...a, 0], [...b, 0], [...b, h]], [[...a, 0], [...b, h], [...a, h]]); if (i) { const c = i[k], d = i[(k + 1) % m]; out.push([[...a, h], [...b, h], [...d, h]], [[...a, h], [...d, h], [...c, h]], [[...a, 0], [...d, 0], [...b, 0]], [[...a, 0], [...c, 0], [...d, 0]], [[...c, 0], [...d, h], [...d, 0]], [[...c, 0], [...c, h], [...d, h]]) } else { const c = [0, 0]; out.push([[...a, h], [...b, h], [...c, h]], [[...a, 0], [...c, 0], [...b, 0]]) } } return out }
const block = (L, b, t) => { const p = [[-L / 2, -b / 2], [L / 2, -b / 2], [L / 2, b / 2], [-L / 2, b / 2]]; return prism([p], t).map(T => T.map(([x, y, z]) => [x + L / 2, y, z - t / 2])) } // x 0..L, y and z centred
const ring = (r, m) => Array.from({ length: m }, (_, k) => [r * Math.cos((k + 0.5) * 2 * PI / m), r * Math.sin((k + 0.5) * 2 * PI / m)])
const rot = (ax, deg) => { const l = Math.hypot(...ax), [x, y, z] = ax.map(q => q / l), c = Math.cos(deg * PI / 180), s = Math.sin(deg * PI / 180), C = 1 - c, M = [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C]; return p => [0, 1, 2].map(r => M[r * 3] * p[0] + M[r * 3 + 1] * p[1] + M[r * 3 + 2] * p[2]) }

const S = createStress({ inline: true }), same = p => p
const run = async (p, o) => { let quick; S.load(p); const fine = await S.solve({ material: solid, nodes: 40000, ...o, onProgress: m => { if (m.result) quick = m.result } }); return { quick, fine } }
const farthest = (r, dir) => { let m = 0; for (let k = 0; k < r.view.displacement.length; k += 3) { const d = r.view.displacement, q = d[k] * dir[0] + d[k + 1] * dir[1] + d[k + 2] * dir[2]; if (Math.abs(q) > Math.abs(m)) m = q } return m }
const beam = async (L, b, t, F, turn = same) => { const p = part(block(L, b, t), { turn }), dir = turn([0, 0, -1]); return { p, dir, ...await run(p, { fixed: [{ point: turn([0, 0.1, 0.1]), normal: turn([-1, 0, 0]) }], loads: [{ point: turn([L, 0.1, 0.1]), normal: turn([1, 0, 0]), force: dir.map(q => q * F) }] }) } }

console.log('Straight pull: 80 x 10 x 6 bar, 600 N')
{ const p = part(block(80, 10, 6)), { quick, fine } = await run(p, { fixed: [{ point: [0, 1, 1], normal: [-1, 0, 0] }], loads: [{ point: [80, 1, 1], normal: [1, 0, 0], force: [600, 0, 0] }] })
  near('stretch, quick', farthest(quick, [1, 0, 0]), 600 * 80 / E / 60, 3); near('stretch, fine', farthest(fine, [1, 0, 0]), 600 * 80 / E / 60, 2)
  let mid = 0, c = 0; const { v, stress } = fine.view; for (let k = 0; k < stress.length; k++) if (Math.abs(v[k * 3] - 40) < 8) { mid += stress[k]; c++ } near('stress in the middle', mid / c, 10, 1); ok('push back equals push', Math.abs(fine.reaction[0] + 600) < 1.5, fine.reaction) }

console.log('Beams held at one end, pushed at the other')
for (const [L, b, t, F] of [[60, 12, 12, 40], [100, 10, 10, 20], [160, 8, 8, 5], [100, 20, 4, 5], [100, 4, 20, 20], [120, 20, 2, 1], [120, 2, 20, 10]]) {
  const { quick, fine } = await beam(L, b, t, F), I = b * t ** 3 / 12, want = F * L ** 3 / 3 / E / I + F * L / (5 / 6 * G * b * t), at = fine.maxStressAt[0], s = F * (L - at) * t / 2 / I, name = `${L} x ${b} x ${t}, L/t ${L / t}`
  near(`${name}: bend, quick`, -farthest(quick, [0, 0, 1]), want, 8); near(`${name}: bend, fine`, -farthest(fine, [0, 0, 1]), want, 5); near(`${name}: peak stress, x=${at.toFixed(1)}`, fine.maxStress, s, 12)
  ok('reaction', Math.abs(fine.reaction[2] - F) < 0.01 * F, fine.reaction)
}
console.log('The same beam turned in space (100 x 10 x 10, 20 N)')
const base = (await beam(100, 10, 10, 20)).fine
for (const [ax, deg] of [[[0, 1, 0], 30], [[0, 0, 1], 45], [[1, 2, 3], 57]]) { const turn = rot(ax, deg), { fine, dir } = await beam(100, 10, 10, 20, turn); near(`turned ${deg} degrees about ${ax}: bend`, farthest(fine, dir), base.maxDisplacement, 1); near('  peak stress', fine.maxStress, base.maxStress, 3) }
console.log('Worst case: a beam that does NOT line up with the grid (alignment switched off)')
for (const [t, h, deg] of [[10, 2, 30], [10, 1.2, 30], [4, 1, 30], [4, 0.7, 20]]) {
  const turn = rot([0, 1, 0], deg), p = part(block(100, 12, t), { turn }), P = prepare(p, false), all = faces(p), end = d => all.find(f => f.normal.reduce((s, q, k) => s + q * turn(d)[k], 0) > 0.99).triangles, dir = turn([0, 0, -1])
  const sys = await system(P, h, material(solid), [{ triangles: end([-1, 0, 0]) }], async () => {}), b = loadVector(sys, [{ triangles: end([1, 0, 0]), force: dir }]), { x } = await raw(sys.Ls, b, { tick: async () => {} }), f = read(sys, x, p.v); let m = 0; for (let k = 0; k < f.displacement.length; k += 3) m = Math.max(m, f.displacement[k] * dir[0] + f.displacement[k + 1] * dir[1] + f.displacement[k + 2] * dir[2])
  near(`slanted ${deg} degrees, ${(t / h).toFixed(1)} bricks thick: bend`, m, 100 ** 3 / 3 / E / (12 * t ** 3 / 12) + 100 / (5 / 6 * G * 12 * t), 8)
}

console.log('Plate with a hole, 120 x 60 x 4, hole 10, pulled 2400 N')
{ const m = 96, r = 5, hole = ring(r, m), out = hole.map(([x, y]) => { const s = Math.min(60 / Math.abs(x), 30 / Math.abs(y)); return [x * s, y * s] }); for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) { let k = 0, e = 1e9; out.forEach((q, j) => { const d = Math.hypot(q[0] - sx * 60, q[1] - sy * 30); if (d < e) { e = d; k = j } }); out[k] = [sx * 60, sy * 30] }
  const p = part(prism([out, hole], 4)), { quick, fine } = await run(p, { fixed: [{ point: [-60, 1, 2], normal: [-1, 0, 0] }], loads: [{ point: [60, 1, 2], normal: [1, 0, 0], force: [2400, 0, 0] }] }), a = 10 / 60, Kt = (3 - 3.14 * a + 3.667 * a * a - 1.527 * a ** 3) / (1 - a)
  near('peak over average pull (Kt), quick', quick.maxStress / 10, Kt, 50); near('peak over average pull (Kt), fine', fine.maxStress / 10, Kt, 12); console.log('       highest single point', (fine.rawMaxStress / 10).toFixed(2), 'brick', fine.cell.toFixed(2)); ok('peak sits on the hole, across the pull', Math.abs(Math.hypot(fine.maxStressAt[0], fine.maxStressAt[1]) - 5) < 0.4 && Math.abs(fine.maxStressAt[1]) > 4.5, fine.maxStressAt)
  const f = patch(p, [0, 5, 2]); ok('tapping the hole finds a round face', f.type === 'round' && Math.abs(f.radius - 5) < 0.05 && f.hollow && Math.abs(Math.abs(f.axis[2]) - 1) < 1e-6 && Math.abs(f.area / (2 * PI * 5 * 4) - 1) < 0.01, JSON.stringify([f.type, f.radius, f.area])); const g = patch(p, [30, 10, 4], [0, 0, 1]); ok('tapping the top finds the whole flat face', g.type === 'flat' && Math.abs(g.area / (7200 - 25 * PI) - 1) < 0.01, g.area)
}
console.log('Twist: round bar 10 thick, 80 long')
{ const p = part(prism([ring(5, 72)], 80)), F = 50, d = 3, J = PI * 5 ** 4 / 2, { fine } = await run(p, { fixed: [{ point: [0, 0, 0], normal: [0, 0, -1] }], loads: [{ point: [d, 0, 80], normal: [0, 0, 1], radius: 1.5, force: [0, F, 0] }, { point: [-d, 0, 80], normal: [0, 0, 1], radius: 1.5, force: [0, -F, 0] }] }), T = 2 * F * d
  const { v, displacement: u, stress } = fine.view, turnAt = z => { let s = 0, c = 0; for (let k = 0; k < stress.length; k++) { const [x, y, q] = v.subarray(k * 3, k * 3 + 3), r = Math.hypot(x, y); if (Math.abs(q - z) < 3 && r > 4.8) { s += (x * u[k * 3 + 1] - y * u[k * 3]) / r / r / q; c++ } } return s / c }; let s = 0, c = 0; for (let k = 0; k < stress.length; k++) if (Math.abs(v[k * 3 + 2] - 40) < 12) { s += stress[k]; c++ }
  near('twist per mm', turnAt(50), T / G / J, 5); near('surface stress', s / c, Math.sqrt(3) * T * 5 / J, 8) }

console.log('Infill: 100 x 20 x 10 beam, 3 walls (1.35 mm skin), 20% infill, as a sandwich')
{ const w = 1.35, c = coreStiffness(0.2), I = (20 * 1000 - (20 - 2 * w) * (10 - 2 * w) ** 3 * (1 - c)) / 12, A = 200 - (20 - 2 * w) * (10 - 2 * w) * (1 - c), p = part(block(100, 20, 10)), { fine } = await run(p, { material: { id: 'PLA', infill: 20, walls: 3 }, fixed: [{ point: [0, 1, 1], normal: [-1, 0, 0] }], loads: [{ point: [100, 1, 1], normal: [1, 0, 0], force: [0, 0, -20] }] }); near('bend', -farthest(fine, [0, 0, 1]), 20 * 1e6 / 3 / E / I + 20 * 100 / (G * 2 * w * 10 + G * c * (20 - 2 * w) * 10), 10); console.log('       (', A.toFixed(0), 'of 200 mm2 as solid plastic)') }

console.log('Layers')
{ for (const f of [...FLIPS, null]) { const a = layerAxis(f), want = !f || f === 'X' || f === 'Z' || f === '-Z' ? 2 : f.includes('Y') ? 1 : 0; ok('layer axis for ' + f, Math.abs(Math.abs(a[want]) - 1) < 1e-6, a) }
  const go = async flip => (await run(part(block(80, 10, 6), { flip }), { fixed: [{ point: [0, 1, 1], normal: [-1, 0, 0] }], loads: [{ point: [80, 1, 1], normal: [1, 0, 0], force: [600, 0, 0] }] })).fine, a = await go(null), b = await go('-X'), c = await go('-Y')
  near('safety pulled along the layers', a.safety, 5.25, 4); near('safety on its side, still along the layers', c.safety, 5.25, 4); near('safety standing up, pulled across the layers', b.safety, 3.31, 4); ok('and says why', b.failure === 'layers' && a.failure === 'material') }

console.log('Same grid tricks: size, direction, reuse')
{ const p = part(block(60, 12, 12)), hold = { fixed: [{ point: [0, 1, 1], normal: [-1, 0, 0] }] }, push = f => ({ loads: [{ point: [60, 1, 1], normal: [1, 0, 0], force: f }] }), { fine } = await run(p, { ...hold, ...push([0, 0, -40]) }), x3 = S.scale(fine, 3)
  let e = 0; const t = await S.solve({ ...hold, ...push([0, 0, -120]), material: solid, nodes: 40000 }); for (let k = 0; k < t.view.stress.length; k++) e = Math.max(e, Math.abs(t.view.stress[k] - x3.view.stress[k])); ok('three times the force is three times the stress', e < 2e-3 * t.maxStress && Math.abs(x3.safety * 3 / fine.safety - 1) < 1e-6 && Math.abs(x3.breakForce / fine.breakForce - 1) < 1e-6, e)
  console.log('  other size   ', t.ms.toFixed(0), 'ms,', t.steps, 'steps'); ok('other size needs no solving', t.steps === 0)
  let clock = performance.now(); const aim = await S.follow(fine), took = performance.now() - clock; clock = performance.now(); const a = aim([13, -21, 8]), inst = performance.now() - clock, b = await S.solve({ ...hold, ...push([13, -21, 8]), material: solid, nodes: 40000 }), fresh = (await run(p, { ...hold, ...push([13, -21, 8]) })).fine; e = 0; let e2 = 0; for (let k = 0; k < a.view.stress.length; k++) { e = Math.max(e, Math.abs(a.view.stress[k] - b.view.stress[k])); e2 = Math.max(e2, Math.abs(a.view.stress[k] - fresh.view.stress[k])) }
  console.log('  any direction: ready after', took.toFixed(0), 'ms, then', inst.toFixed(1), 'ms each'); ok('dragged direction matches', e < 2e-3 * b.maxStress, e); near('  dragged movement against a clean solve', a.maxDisplacement, fresh.maxDisplacement, 1); near('  dragged peak against a clean solve', a.maxStress, fresh.maxStress, 10); console.log(`  worst single point differs ${(e2 / fresh.maxStress * 100).toFixed(0)}% of peak: the closer look stays at the first hot spot while dragging`); ok('reaction follows', Math.abs(a.reaction[1] - 21) < 0.2, a.reaction)
  const old = S.solve({ ...hold, ...push([1, 0, 0]), material: 'PETG' }), next = S.solve({ ...hold, ...push([0, 0, -40]), material: 'TPU' }); await fails('a newer test replaces the old one', () => old, 'Stopped', /newer/); const r = await next; ok('newer one arrives', r.material.id === 'TPU' && r.stage === 'fine'); const q = S.solve({ ...hold, ...push([1, 0, 0]), material: 'ABS' }); S.stop(); await fails('stop', () => q, 'Stopped', /Stopped/) }

console.log('Words, colours')
{ const go = async F => (await beam(100, 20, 4, F)).fine, a = await go(2), b = await go(20), c = await go(60); ok('ok', a.verdict.level === 'ok', a.verdict); ok('warn', b.verdict.level === 'warn', b.verdict); ok('bad', c.verdict.level === 'bad', c.verdict); for (const r of [a, b, c]) console.log(`  ${r.verdict.level.padEnd(4)} ${r.verdict.title}. ${r.verdict.detail}`)
  const lum = t => { const [r, g, b] = colorRamp(t).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b }; let falls = true; for (let t = 0; t < 1; t += 0.05) if (lum(t + 0.05) >= lum(t)) falls = false; ok('colours always get darker', falls); ok('legend', legend(a).stops.length === 5 && legend(a).max === 52.5)
  ok('per point arrays match the part', a.displacement.length === 24 * 3 || a.displacement.length === a.stress.length * 3) }

console.log('Broken input')
{ const good = block(20, 10, 10), hold = { fixed: [{ point: [0, 1, 1], normal: [-1, 0, 0] }], loads: [{ point: [20, 1, 1], normal: [1, 0, 0], force: [0, 0, -5] }] }
  await fails('a side is missing', () => run(part(good.slice(2)), hold), 'BadMesh', /does not close/); await fails('one flat sheet', () => run(part([[[0, 0, 0], [9, 0, 0], [0, 9, 0]]]), hold), 'BadMesh', /./); const nan = part(good); nan.v[4] = NaN; await fails('broken numbers', () => run(nan, hold), 'BadMesh', /./); await fails('empty', () => run({ v: new Float32Array(), i: new Uint32Array(), n: new Float32Array(), box: { size: [0, 0, 0] } }, hold), 'BadMesh', /./)
  await fails('nothing held', () => run(part(good), { ...hold, fixed: [] }), 'BadSetup', /held/); await fails('no force', () => run(part(good), { ...hold, loads: [{ ...hold.loads[0], force: [0, 0, 0] }] }), 'BadSetup', /zero/); await fails('unknown material', () => run(part(good), { ...hold, material: 'cheese' }), 'Error', /cheese/)
  await fails('pushed on a separate piece', () => run(part([...good, ...block(20, 10, 10).map(t => t.map(([x, y, z]) => [x + 40, y, z]))]), { ...hold, loads: [{ point: [60, 1, 1], normal: [1, 0, 0], force: [0, 0, -5] }] }), 'NotJoined', /separate/)
  const inside = await run(part(good.map(([a, b, c]) => [a, c, b])), { fixed: [{ point: [0, 1, 1] }], loads: [{ point: [20, 1, 1], force: [0, 0, -5] }] }), right = await run(part(good), hold); ok('a mesh turned inside out still works', Math.abs(inside.fine.maxDisplacement / right.fine.maxDisplacement - 1) < 0.02, [inside.fine.maxDisplacement, right.fine.maxDisplacement]) }

console.log('The real headphone hook, held at the jaws, 5 N on the hook')
const core = await (await import('./oc.mjs')).boot(), open = async id => { const d = (await import(`../src/designs/${id}.js`)).default, o = core.run(d.code, Object.fromEntries(d.params.map(p => [p.key, p.value]))); return (o.parts || o).filter(p => p.kind !== 'bought').map(p => core.meshPart(p)) }
{ const frame = (await open('clamp')).find(p => p.name === 'Frame'), s = suggest(frame), loads = s.loads.map(l => ({ ...l, force: [0, 0, -5] })), { quick, fine } = await run(frame, { fixed: s.fixed, loads }), infill = (await run(frame, { fixed: s.fixed, loads, material: 'PLA' })).fine
  ok('suggest holds the jaws and pushes the hook', s.fixed.length === 2 && /jaws/.test(s.how) && s.loads[0].normal[2] > 0.9 && Math.abs(s.loads[0].point[2] + 30) < 1, s.note)
  // By hand, W 34, t 8: the hook bar runs out from the back wall at x=0..8. Force at its middle, x = -22, so 26 mm from the middle of the wall (x=4).
  // The wall carries M = 5 x 26 = 130 Nmm all the way up to the jaws: s = 6M/(W t^2) plus the pull 5/(W t). Edges are chamfered 1 mm, which costs about 6% of W at the skin.
  const W = 34, t = 8, M = 5 * (4 - s.loads[0].point[0]), sig = 6 * M / W / t ** 2 + 5 / W / t, I = W * t ** 3 / 12
  // Movement down at the push: bar as a cantilever (26 long), plus the turn of the wall below the jaw (34 from bar middle z=-34 to the jaw level z=0) times the arm.
  const a = 26, u = 5 * a ** 3 / 3 / E / I + M * 34 / E / I * a; { const { v, displacement: d, stress } = fine.view, L = s.loads[0].point; let k = 0, e = 1e9, m = 0, c = 0; for (let j = 0; j < stress.length; j++) { const q = Math.hypot(v[j * 3] - L[0], v[j * 3 + 1] - L[1], v[j * 3 + 2] - L[2]); if (q < e) { e = q; k = j } if (v[j * 3] < 0.01 && v[j * 3] > -0.01 && Math.abs(v[j * 3 + 2] + 14) < 6 && Math.abs(v[j * 3 + 1]) < 12) { m += stress[j]; c++ } }
    near('stress on the back of the wall, by hand', m / c, sig, 12); near('movement at the push, by hand', -d[k * 3 + 2], u, 25); console.log(`  peak ${(fine.maxStress / sig).toFixed(2)} times the hand sum, at the inner corner where hook meets wall`); ok('peak is a plausible corner', fine.maxStress > sig && fine.maxStress < 2 * sig) }
  console.log(`  quick ${quick.maxStress.toFixed(2)} MPa, ${quick.maxDisplacement.toFixed(3)} mm in ${quick.ms.toFixed(0)} ms (${quick.nodes} nodes). Fine ${fine.maxStress.toFixed(2)} MPa, ${fine.maxDisplacement.toFixed(3)} mm in ${fine.ms.toFixed(0)} ms (${fine.nodes} nodes), at ${fine.maxStressAt.map(v => v.toFixed(0))}, ${fine.cellsThrough} bricks thick there`)
  console.log(`  20% infill: ${infill.maxStress.toFixed(2)} MPa, ${infill.maxDisplacement.toFixed(3)} mm, safety ${infill.safety.toFixed(0)}, gives way near ${infill.breakForce.toFixed(0)} N. ${infill.verdict.detail}`); ok('infill is weaker than solid', infill.maxDisplacement > fine.maxDisplacement) }

if (!process.argv.includes('--quick')) {
  console.log('Every printed part of every design, no input at all'); const q = [], f = []; let slow = ''
  for (const id of ['rover', 'gripper', 'crank', 'clamp', 'gears', 'box']) for (const p of await open(id)) {
    const c0 = process.cpuUsage(); let c1; S.load(p); try { const s = suggest(p); const r = await S.solve({ ...s, material: 'PLA', onProgress: m => { if (m.result) c1 = process.cpuUsage(c0) } }), c2 = process.cpuUsage(c0), qs = (c1.user + c1.system) / 1000, fs = (c2.user + c2.system) / 1000; q.push(qs); f.push(fs)
      console.log(`  ${(id + ' ' + p.name).padEnd(22)} ${s.how.padEnd(32)} quick ${qs.toFixed(0).padStart(5)} ms  fine ${fs.toFixed(0).padStart(5)} ms  ${String(r.nodes).padStart(6)} nodes ${String(r.steps).padStart(3)} steps  ${r.maxStress.toFixed(2).padStart(6)} MPa ${r.maxDisplacement.toFixed(3).padStart(7)} mm  safety ${r.safety.toFixed(1).padStart(6)}  ${r.verdict.title}`)
      ok(id + ' ' + p.name, Number.isFinite(r.safety) && r.maxStress > 0 && [0, 1, 2].every(d => Math.abs(r.reaction[d] + r.force[d]) < 0.05), r.reaction) } catch (e) { ok(id + ' ' + p.name, false, e.name + ' ' + e.message) } }
  const mid = a => a.slice().sort((x, y) => x - y)[a.length >> 1]; console.log(`  quick: middle ${mid(q).toFixed(0)} ms, slowest ${Math.max(...q).toFixed(0)}. fine: middle ${mid(f).toFixed(0)} ms, slowest ${Math.max(...f).toFixed(0)}  (processor time in node, all threads)`); ok('quick under 1 s for a typical part', mid(q) < 1000, mid(q)); ok('fine under 6 s for a typical part', mid(f) < 6000, mid(f))
}
S.dispose(); console.log(bad ? `${bad} of ${n} FAILED` : `All ${n} checks passed`); process.exit(bad ? 1 : 0)
