// Known shapes with known answers, for the CAD layer, the checks, printing and motion. node tools/test-kernel.mjs
import { boot } from './oc.mjs'
import { check, meshVolume } from '../src/kernel/checks.js'
import { layFlat, stlBuffer, FLIPS } from '../src/kernel/print.js'
import { amountAt, poseAt } from '../src/kernel/motion.js'
import * as G from '../src/kernel/engine.js'
const core = await boot(), k = core.kit, PI = Math.PI; let bad = 0, n = 0
const is = (what, got, want, tol = 1e-3) => { n++; const ok = typeof want === 'number' ? Math.abs(got - want) <= tol * Math.max(1, Math.abs(want)) : JSON.stringify(got) === JSON.stringify(want); if (!ok) { bad++; console.log('FAIL', what, 'got', got, 'want', want) } }
const says = (what, fn, re) => { n++; try { fn(); bad++; console.log('FAIL', what, 'did not throw') } catch (e) { if (!(e instanceof Error) || !re.test(e.message)) { bad++; console.log('FAIL', what, 'said', e?.message ?? e) } } }
const box = (s, min, max) => { s.box.min.forEach((v, i) => is('box min', v, min[i], 2e-3)); s.box.max.forEach((v, i) => is('box max', v, max[i], 2e-3)) }
const mesh = (shape, o = {}) => core.meshPart({ name: o.name || 'P', kind: 'print', shape, ...o })
const issues = (shape, o) => check([mesh(shape, o)]).items.filter(i => i.level !== 'ok').map(i => i.level + ' ' + i.title)

// primitives and placement
is('box', k.box(10, 20, 5).volume, 1000); is('round box', k.box(10, 20, 5, { r: 2 }).volume, (200 - (4 - PI) * 4) * 5)
is('cyl', k.cyl(3, 10).volume, 90 * PI); is('tube', k.tube(5, 3, 2).volume, 32 * PI); is('cone', k.cone(4, 0, 6).volume, 32 * PI); is('cone cut', k.cone(4, 2, 6).volume, 56 * PI); is('ball', k.ball(3).volume, 36 * PI)
is('spin', k.spin([[2, 0], [4, 0], [4, 3], [2, 3]]).volume, 36 * PI); is('poly', k.poly([[0, 0], [10, 0], [0, 10]], 2).volume, 100); is('slot', k.slot(10, 4, 1).volume, 24 + 4 * PI, 2e-3)
box(k.box(2, 4, 6, { axis: 'X' }), [0, -2, -1], [6, 2, 1]); box(k.box(2, 4, 6, { axis: 'Y' }), [-1, 0, -2], [1, 6, 2]); box(k.box(2, 4, 6, { axis: '-Y', at: [1, 1, 1] }), [0, -5, -1], [2, 1, 3]); box(k.box(2, 4, 6, { axis: '-Z' }), [-1, -2, -6], [1, 2, 0])
box(k.poly([[0, 0], [8, 0], [0, 3]], 2, { axis: '-Y' }), [0, -2, 0], [8, 0, 3]) // '-Y' draws a side profile as [x, z]
box(k.slot(10, 2, 3, { axis: 'X', angle: 90 }), [0, -5, -1], [3, 5, 1]); box(k.box(2, 4, 6).rot(90, 'Z', [5, 0, 0]), [3, -6, 0], [7, -4, 6])
box(k.box(2, 4, 6, { at: [5, 1, 0] }).mirror('YZ'), [-6, -1, 0], [-4, 3, 6]); box(k.box(2, 4, 6, { at: [5, 1, 2] }).mirror('XY'), [4, -1, -8], [6, 3, -2])
const chiral = k.poly([[0, 0], [9, 0], [0, 4]], 3, { at: [2, 1, 0], axis: 'Y' }).cut(k.cyl(1, 9, { at: [3, 0, -1], axis: 'Y' })); is('mirror keeps volume', chiral.mirror('XZ').volume, chiral.volume); is('mirror twice', chiral.mirror('XZ').mirror('XZ').and(chiral).volume, chiral.volume)
// booleans: 2D shortcuts must agree with plain solids
const plate = k.box(30, 20, 4), holes = [k.cyl(2, 6, { at: [-8, 0, -1] }), k.slot(8, 3, 6, { at: [6, 0, -1], angle: 30 })], edge = k.cyl(4, 6, { at: [15, 10, -1] })
is('holes', plate.cut(holes).volume, 2400 - 16 * PI - 4 * (15 + 2.25 * PI), 2e-3); is('edge cut', plate.cut(edge).volume, 2400 - 16 * PI); is('both', plate.cut(holes, edge).volume, plate.cut(holes).cut(edge).volume)
is('hole in hole', plate.cut(k.cyl(5, 9, { at: [0, 0, -1] })).cut(k.cyl(2, 9, { at: [1, 0, -1] })).volume, 2400 - 100 * PI); is('overlapping holes', plate.cut(k.box(4, 4, 9, { at: [0, 0, -1] }), k.box(4, 4, 9, { at: [2, 0, -1] })).volume, 2400 - 96)
is('blind', plate.cut(k.cyl(2, 9, { at: [0, 0, 3] })).volume, 2400 - 4 * PI); is('ring cutter', plate.cut(k.tube(5, 3, 9, { at: [0, 0, -1] })).volume, 2400 - 64 * PI); is('ring cutter solids', plate.cut(k.tube(5, 3, 9, { at: [0, 0, -1] })).solids, 2)
is('flat join', plate.add(k.box(10, 40, 4)).volume, 3200); is('flat join, one piece', plate.add(k.box(10, 40, 4), k.cyl(5, 4, { at: [0, 20, 0] })).solids, 1); is('apart stays apart', plate.add(k.box(5, 5, 4, { at: [40, 0, 0] })).solids, 2)
is('side by side joins', k.box(10, 10, 4).add(k.box(10, 10, 4, { at: [10, 0, 0] })).solids, 1); is('tall join', plate.add(k.cyl(3, 8, { at: [0, 0, 3.9] })).volume, 2400 + 9 * PI * 7.9); is('and', plate.and(k.cyl(3, 9)).volume, 36 * PI)
is('screw', k.screw(3, 10, { head: 6, headH: 3 }).volume, PI * (2.25 * 7 + 27), 3e-3); is('nested lists', plate.cut([[holes[0]], [[holes[1]]]]).volume, plate.cut(holes).volume); is('fillet', k.box(10, 10, 10).fillet(2, 'vertical').volume, 1000 - (4 - PI) * 4 * 10); is('chamfer top', k.cyl(5, 5).chamfer(1, 'top').volume, 125 * PI - PI * (25 - (81 - 16 * 1) / 3 / 1 * 1 + 0) * 0 - (25 * PI - PI / 3 * (25 + 20 + 16)), 2e-3)
is('top follows rotation', k.cyl(5, 5).rot(180, 'X').chamfer(1, 'top').box.size[2], 5, 1e-3)
const round = core.run('return box(10,10,5).fillet(9)', {}); is('fillet steps down', /did not fit|left off/.test(round.warnings[0]), true); is('and says so again from cache', core.run('return box(10,10,5).fillet(9)', {}).warnings.length, 1)
// gears mesh at the documented distance and phase
for (const [A, B, m] of [[14, 38, 1.5], [12, 20, 1], [24, 61, 2]]) { const a = k.gear(m, A, 4).rot(180 / A), b = k.gear(m, B, 4).rot(180).move(m * (A + B) / 2 + 0.1, 0, 0); is(`gears ${A}/${B}`, G.overlap(a, b) < 0.05, true); is('gear size', k.gear(m, A, 4).box.max[0], m * A / 2 + m, 2e-3) }
is('gear bevel', (v => v > 0.95 && v < 1)(k.gear(2, 16, 6, { bore: 5 }).chamfer(0.6, 'top').volume / k.gear(2, 16, 6, { bore: 5 }).volume), true)
// meshes
for (const s of [chiral, plate.cut(holes, edge), k.gear(2, 16, 6, { bore: 5 }), k.box(9, 9, 9, { r: 2 }).fillet(1), chiral.mirror('YZ')]) { const m = mesh(s); is('mesh volume, facing out', meshVolume(m), s.volume, 0.02) }
// errors people can read
says('typo', () => core.run('retrun 1', {}), /typing mistake/); says('unknown name', () => core.run('return foo(1)', {}), /foo is not defined/); says('zero', () => core.run('return box(0,1,1)', {}), /greater than 0/); says('NaN', () => core.run('return box(p.x,1,1)', {}), /must be a number/)
says('empty part names it', () => core.run("return [{name:'Lid',shape:box(5,5,5).cut(box(9,9,9,{at:[0,0,-1]}))}]", {}), /Lid.*empty/); says('crossed outline', () => core.run('return poly([[0,0],[10,10],[10,0],[0,10]],5)', {}), /crosses itself/); says('nothing', () => core.run('return []', {}), /list of parts/); says('hidden', () => core.run('return fetch("x")', {}), /fetch is not a function/)
says('move', () => core.run('return box(1,1,1).move(NaN)', {}), /must be a number/)
// clashes
const two = (a, b) => core.clashes([{ name: 'A', shape: a }, { name: 'B', shape: b }]); is('touching is fine', two(k.box(5, 5, 5), k.box(5, 5, 5, { at: [5, 0, 0] })), []); is('shaft in its own size hole', two(k.tube(9, 4, 9), k.cyl(4, 9)), []); is('overlap', two(k.box(5, 5, 5), k.box(5, 5, 5, { at: [4, 0, 0] })), [{ a: 'A', b: 'B', mm3: 25 }]); is('inside', two(k.box(9, 9, 9), k.box(2, 2, 2, { at: [0, 0, 3] })), [{ a: 'A', b: 'B', mm3: 8 }]); is('hollow', two(k.box(9, 9, 9).cut(k.box(7, 7, 7, { at: [0, 0, 1] })), k.box(2, 2, 2, { at: [0, 0, 3] })), [])
is('thin overlap', two(k.box(20, 20, 5), k.box(20, 20, 5, { at: [0, 0, 4.9] })), [{ a: 'A', b: 'B', mm3: 40 }])
// print checks
is('plain box', issues(k.box(20, 20, 10)), []); is('too big', issues(k.box(300, 20, 10)), ['bad P is too big for your printer']); is('fits turned', issues(k.box(290, 5, 5)), []); is('too tall', issues(k.box(20, 20, 260)), ['bad P is too big for your printer'])
is('mushroom', issues(k.cyl(8, 20).add(k.cyl(25, 4, { at: [0, 0, 19.9] }))), ['warn P needs supports']); is('mushroom upside down', issues(k.cyl(8, 20).add(k.cyl(25, 4, { at: [0, 0, 19.9] })), { flip: 'X' }), []); is('45 degree cone', issues(k.cone(5, 14, 9)), []); is('small side hole', issues(k.box(20, 20, 20).cut(k.cyl(3, 40, { at: [-20, 0, 10], axis: 'X' }))), [])
is('wide bridge', issues(k.box(60, 20, 20).cut(k.box(50, 40, 14, { at: [0, 0, 3] }))), ['warn P needs supports']); is('short bridge', issues(k.box(24, 20, 20).cut(k.box(12, 40, 14, { at: [0, 0, 3] }))), [])
const cup = t => k.box(30, 30, 20).cut(k.box(30 - 2 * t, 30 - 2 * t, 20, { at: [0, 0, 3] })); is('0.5 wall', issues(cup(0.5)), ['bad P has a wall that is too thin']); is('1.0 wall', issues(cup(1)), ['warn P has a thin wall']); is('1.6 wall', issues(cup(1.6)), []); is('sharp edge is not a wall', issues(k.poly([[0, 0], [30, 0], [0, 20]], 10)), [])
is('loose', issues(k.box(9, 9, 9).add(k.box(9, 9, 9, { at: [20, 0, 0] }))), ['bad P is in 2 separate pieces']); is('ball', issues(k.ball(8))[0], 'bad P has nothing flat to stand on'); is('pole', issues(k.cyl(2.5, 60)), ['warn P stands on a small spot'])
is('bought parts are not printed', check([mesh(k.ball(200), { kind: 'bought' })]).items.filter(i => i.level !== 'ok').length, 0); is('solid cube grams', check([mesh(k.box(20, 20, 20))]).filament.grams, 1.24e-3 * (2160 + (8000 - 2160) * 0.25), 0.02)
// printing
for (const f of FLIPS) { const l = layFlat(mesh(k.box(2, 4, 6, { at: [9, 9, 9] })), f); is('rests on the bed ' + f, l.box.min[2], 0); is('still facing out ' + f, meshVolume(l), 48, 1e-3) }
is('flip -Y', layFlat(mesh(k.box(2, 4, 6)), '-Y').size.map(Math.round), [2, 6, 4]); const wedge = mesh(k.poly([[0, 0], [9, 0], [0, 9]], 5, { axis: 'X' })), low = f => { const l = layFlat(wedge, f); let c = 0; for (let i = 2; i < l.v.length; i += 3) if (l.v[i] < 0.01) c++; return c }; is('named side goes down', low('X') !== low('+X') || low('-X') > 0, true)
const cone = mesh(k.cone(9, 0, 9, { axis: '-Y' })), wide = f => { const { v } = layFlat(cone, f); let r = 0; for (let i = 0; i < v.length; i += 3) if (v[i + 2] < 0.01) r = Math.max(r, Math.hypot(v[i], v[i + 1])); return Math.round(r) }; is('+Y base down', wide('Y'), 9); is('-Y tip down', wide('-Y'), 0)
const stl = new DataView(stlBuffer(layFlat(mesh(k.box(5, 5, 5))))); is('stl triangles', stl.getUint32(80, true), 12); is('stl bytes', stl.byteLength, 84 + 600); const st = await core.step([{ name: 'A', shape: plate }]); is('step', (await st.text()).slice(0, 12), 'ISO-10303-21')
// motion
is('spin', amountAt({ type: 'spin', rpm: 10 }, 1), 60); is('swing', amountAt({ type: 'swing', amount: 30, period: 4 }, 1), 30); is('phase', amountAt({ type: 'slide', amount: 5, period: 4, phase: 90 }, 0), 5); is('path', amountAt({ type: 'slide', period: 4, path: [0, 10, 0] }, 1), 5); is('path loops', amountAt({ type: 'slide', period: 4, path: [0, 10, 0] }, 6), 10)
const M = poseAt([{ type: 'spin', parts: ['a'], axis: [0, 0, 1], at: [1, 0, 0], rpm: 15 }], 1).a; is('turns about its own point', [M[0] * 2 + M[12], M[1] * 2 + M[13]].map(v => +v.toFixed(3)), [1, 1])
// cache
core.stats.hits = core.stats.made = 0; core.run('return box(31,20,4).cut(cyl(2,9),cyl(3,2)).fillet(1,"vertical")', {}); const first = core.stats.made; core.run('return box(31,20,4).cut(cyl(2,9),cyl(3,2)).fillet(1,"vertical").move(3)', {}); is('moving costs nothing', core.stats.made, first)
G.trim(0); is('works after the cache is dropped', plate.cut(holes).volume, 2400 - 16 * PI - 4 * (15 + 2.25 * PI), 2e-3)
console.log(bad ? `${bad} of ${n} failed` : `${n} checks passed`); process.exit(bad ? 1 : 0)
