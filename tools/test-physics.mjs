// "Try it" physics on the real designs. node tools/test-physics.mjs [ids]   Prints what it measured, fails on anything wrong.
import { boot } from './oc.mjs'
import { designs } from '../src/designs/index.js'
import { createPhysics } from '../src/sim/physics.js'
import { cleanSim, validateDesign } from '../shared/protocol.js'
const core = await boot(), only = process.argv[2]?.split(','), FPS = 1 / 60; let bad = 0, n = 0
const ok = (what, pass, got = '') => { n++; if (!pass) bad++; if (!pass || got !== '') console.log(pass ? '  ok  ' : '  FAIL', what, got) }
const near = (what, got, want, tol) => ok(what, Math.abs(got - want) <= tol, `${+got.toFixed(3)} (want ${+want.toFixed(3)} ± ${+tol.toFixed(3)})`)
const cpu = () => process.cpuUsage().user / 1000
async function make(id, more = {}, params = {}) {
  const d = (await designs.find(q => q.id === id).load()).default, r = core.run(d.code, { ...Object.fromEntries(d.params.map(p => [p.key, p.value])), ...params }), parts = r.parts.map(p => core.meshPart(p)), events = []
  const P = await createPhysics({ parts, motion: r.motion, sim: r.sim, onEvent: e => events.push(e), ...more }); P.events = events; P.parts = parts; P.motion = r.motion; return P
}
const run = (P, s, f) => { for (let i = 0; i < Math.round(s / FPS); i++) { P.step(FPS); f?.(i * FPS) } }
const at = (m, p) => [0, 1, 2].map(r => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]), dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]))
const ang = m => Math.atan2(m[1], m[0]) * 180 / Math.PI, prop = (P, i = 0) => P.props()[i].matrix
const total = f => { let last = null, sum = 0; return () => { const a = f(); if (last !== null) sum += ((a - last + 540) % 360) - 180; last = a; return sum } } // angle without wrapping
// How far the engine's own bodies are from where the joints say, worst of a run. What is drawn is exact by construction.
const slip = P => { const r = P._.root, s = (r.slip || 0) / .02; r.slip = 0; return s }
const finite = P => Object.values(P.pose()).every(m => m.every(Number.isFinite)) && P.props().every(p => p.matrix.every(Number.isFinite))
const want = id => !only || only.includes(id)

// ---------- every design: starts where it was drawn, runs 20 s in one piece ----------
for (const { id } of designs) if (want(id)) {
  console.log(id); const t0 = cpu(), P = await make(id), made = cpu() - t0, first = P.pose()
  ok('starts as drawn', P.parts.every(p => first[p.name] && dist(at(first[p.name], p.box.min), p.box.min) < .01)); ok('built', true, `${Math.round(made)} ms of CPU, ${P.mass.toFixed(0)} g, controls: ${P.controls.map(c => `${c.id} (${c.type})`).join(', ') || 'none'}`)
  P.step(FPS); slip(P)
  const go = P.controls.find(c => c.type === 'stick'), t1 = cpu(); let worst = 0
  if (go) P.setControl('drive', { x: .35, y: 1 }); const slide = P.controls.find(c => c.type === 'slider' && c.id !== 'lift')
  run(P, 20, t => { if (slide && Math.abs(t % 4) < FPS / 2) P.setControl(slide.id, t % 8 < 4 ? 100 : 0) }); worst = slip(P); const cost = (cpu() - t1) / 20
  ok('no NaN after 20 s', finite(P)); ok('joints hold', worst < .5, `worst ${worst.toFixed(3)} mm inside the engine, 0 drawn`); ok('cost', cost < 400, `${cost.toFixed(0)} ms of CPU per second`)
  ok('nothing got lost', !P.events.some(e => e.type === 'lost')); P.reset(); const again = P.pose(); ok('reset puts it back', Object.keys(first).every(k => dist(first[k], again[k]) < 1e-6)); P.dispose()
}

if (want('rover')) {
  console.log('rover, driving'); const P = await make('rover'), F = P.parts.find(p => p.name === 'Left tyre').box.size[0] / 2
  run(P, 1.5); ok('goes to sleep', !P.awake); const a = P.pose().Tray; run(P, 2); ok('no jitter at rest', dist(a, P.pose().Tray) < 1e-9); ok('sits level where it was drawn', dist(at(a, [0, 0, 0]), [0, 0, 0]) < .5, dist(at(a, [0, 0, 0]), [0, 0, 0]).toFixed(3) + ' mm'); near('tilt', P.readout().tiltDeg, 0, .5)
  P.setControl('drive', { x: 0, y: 1 }); run(P, 1); const p0 = at(P.pose().Tray, [0, 0, 0]); run(P, 1); const p1 = at(P.pose().Tray, [0, 0, 0]), speed = 2 * Math.PI * F * 100 / 60
  near('speed is circumference x rpm, mm/s', p1[0] - p0[0], speed, speed * .05); ok('straight', Math.abs(p1[1] - p0[1]) < 4, (p1[1] - p0[1]).toFixed(2) + ' mm sideways'); near('wheel rpm', P.readout().rpm[0], 100, 3)
  P.setControl('drive', { x: 0, y: 0 }); run(P, 1.2); ok('stops', P.readout().speed < 2); const c = at(P.pose()['Left wheel'], P.parts.find(p => p.name === 'Left wheel').box.min.map((v, i) => (v + P.parts.find(p => p.name === 'Left wheel').box.max[i]) / 2)), d = at(P.pose()['Right wheel'], P.parts.find(p => p.name === 'Right wheel').box.min.map((v, i) => (v + P.parts.find(p => p.name === 'Right wheel').box.max[i]) / 2)), mid = c.map((v, i) => (v + d[i]) / 2)
  const yaw = total(() => ang(P.pose().Tray)); yaw(); P.setControl('drive', { x: 1, y: 0 }); run(P, 2, yaw); const e = ['Left wheel', 'Right wheel'].map(k => { const b = P.parts.find(p => p.name === k).box; return at(P.pose()[k], b.min.map((v, i) => (v + b.max[i]) / 2)) }), m2 = e[0].map((v, i) => (v + e[1][i]) / 2)
  ok('stick right turns right, on the spot', yaw() < -180 && dist(mid, m2) < 12, `${yaw().toFixed(0)} degrees in 2 s, middle of the axle moved ${dist(mid, m2).toFixed(1)} mm`); ok('upright', !P.readout().tipped)
  P.reset(); P.spawn('ramp'); P.setControl('drive', { x: 0, y: 1 }); run(P, 1.2); const up = P.readout(); ok('climbs a ramp', up.tiltDeg > 8 && up.tiltDeg < 20 && P.pose().Tray[14] > 15, `leans ${up.tiltDeg} degrees, ${P.pose().Tray[14].toFixed(0)} mm up`)
  P.setScene('crates'); const crates = P.props().map(q => q.matrix); P.setControl('drive', { x: 0, y: 1 }); run(P, 3); ok('knocks crates over', P.props().filter((q, i) => dist(q.matrix, crates[i]) > 10).length >= 3 && finite(P)); P.setScene('table')
  // hands
  const g = P.grab([0, 0, 300], [0, 0, -1]); ok('grabs the lid', g?.part === 'Lid' && Math.abs(g.point[2] - 43) < 1); P.drag([0, 0, 300], [0, 0, -1]); ok('null when it misses', P.hit([500, 0, 300], [0, 0, -1]) === null)
  P.grab([0, -300, 40], [0, 1, 0]); let pull = 0; run(P, 1, t => { P.drag([t * 60, -300, 40 + Math.min(120, t * 240)], [0, 1, 0]); pull = Math.max(pull, P.held().newtons) }); ok('lifts off the table', P.readout().height > 40, `height ${P.readout().height} mm, up to ${pull.toFixed(1)} N`)
  run(P, .25, t => P.drag([60 + t * 1200, -300, 160], [0, 1, 0])); P.release(); const v = P.readout().speed; run(P, .1); ok('throw keeps its speed', v > 300 && P.readout().speed > v * .7, `${v} mm/s`); run(P, 4); ok('comes to rest after the throw', !P.awake || P.readout().speed < 5)
  P.reset(); P.drop(400); let land = 0; run(P, 4); land = P.readout(); ok('drop lands and settles', land.height < 1 && !P.awake && !land.tipped, `about ${land.impactG} g, height ${land.height} mm`); ok('landing event', P.events.some(q => q.type === 'land'))
  P.setGravity('moon'); P.drop(200); let t = 0; run(P, 3, s => { if (!t && P.readout().height < 1 && s > .1) t = s }); near('moon fall time, s', t, Math.sqrt(2 * .2 / (9.81 * .165)), .06); P.setGravity('none'); P.poke([0, 0, 300], [0, 0, -1], .01); P.poke([0, -300, 20], [0, 1, 0], .02); run(P, 1); ok('floats without gravity', P.readout().speed > 20); P.setGravity('earth')
  P.reset(); P.setTilt(35); run(P, 1.5); ok('a steep table makes it slide or roll', at(P.pose().Tray, [0, 0, 0])[0] > 10); P.dispose()
  for (const [k, q] of [['small', { length: 84, width: 64, wheel: 38, height: 60 }], ['large', { length: 130, width: 96, wheel: 64 }]]) { const R = await make('rover', {}, q); run(R, 1); ok(k + ' rover stands', !R.readout().tipped && R.readout().tiltDeg < 2, R.readout().tiltDeg + ' degrees'); R.setControl('drive', { x: 0, y: 1 }); run(R, 2); ok(k + ' rover drives', R.readout().forward > 150, R.readout().forward + ' mm/s'); R.dispose() }
}

if (want('gears')) {
  console.log('gears, by hand'); const P = await make('gears'), a = total(() => ang(P.pose()['Small gear'])), b = total(() => ang(P.pose()['Large gear'])), both = () => { a(); b() }; both()
  run(P, 2, both); near('motor runs at 24 rpm, degrees in 2 s', a(), 288, 16); near('ratio', a() / b(), -38 / 14, .005)
  const spin = (name, axis, r, deg) => { const x = P.pose(), a0 = a(), b0 = b(); const pt = q => [axis[0] + r * Math.cos(q), axis[1] + r * Math.sin(q)], top = 300; let q0 = null; for (let k = 0; k < 24 && q0 === null; k++) { const h = P.hit([...pt(k * .26), top], [0, 0, -1]); if (h?.part === name) q0 = k * .26 }
    P.grab([...pt(q0), top], [0, 0, -1]); run(P, 2.5, t => { both(); P.drag([...pt(q0 + Math.min(1, t / 2) * deg * Math.PI / 180), top], [0, 0, -1]) }); const N = P.readout().grabN; P.release(); both(); return [a() - a0, b() - b0, N, x] }
  const [s1, l1] = spin('Large gear', [39.1, 0], 24, 90); near('hand turns the large gear 90', l1, 90, 8); near('and the small one follows', s1 / l1, -38 / 14, .005); near('grabbing switched the motor off', P.controls[0].value, 0, 0)
  const [s2, l2] = spin('Small gear', [0, 0], 8, 180); near('hand turns the knob 180', s2, 180, 15); near('and the large one follows', l2 / s2, -14 / 38, .002); run(P, 6); ok('then it stops', !P.awake); P.dispose()
}

if (want('crank')) {
  console.log('step wheel'); const P = await make('crank'), a = total(() => ang(P.pose().Driver)), b = total(() => ang(P.pose().Wheel)), both = () => { a(); b() }; both(); const dwell = []
  run(P, 15, () => { both(); dwell.push([a(), b()]) }); near('three turns of the crank', a(), 1080, 30); near('make three steps of 60', b(), -180, .5)
  const last = b(); P.setControl('motor', 0); run(P, .3); P.poke([60, -20, 300], [.3, .5, -1], .01); run(P, .5, both); near('the wheel is locked between steps', b(), last, .5)
  P.setControl('motor', 40); run(P, 9, both); near('faster, still in step', b(), -60 * Math.floor((a() + 180) / 360 + .5), 61); ok('one step per turn', Math.abs(a() / 6 + b()) < 61); P.drop(150); run(P, 3); ok('survives a drop', finite(P) && P.readout().height < 2, `about ${P.readout().impactG} g`); P.dispose()
}

if (want('gripper')) {
  console.log('gripper'); const P = await make('gripper'), y0 = prop(P)[14]; run(P, .5); P.setControl('grip', 100); run(P, 1.5); const N = P.readout().pressN; ok('squeezes the block', N > 2 && N < 12, `${N} N`)
  P.setControl('lift', 60); run(P, 2.5); near('lifts it 60 mm', prop(P)[14] - y0, 60, 1); const m = prop(P); P.setTilt(45); run(P, 3); ok('holds it with the table at 45 degrees', dist(m, prop(P)) < 2, dist(m, prop(P)).toFixed(2) + ' mm moved'); P.setTilt(0)
  P.setControl('grip', 0); run(P, 2); ok('lets go', prop(P)[14] < m[14] - 20)
  P.reset(); const g = P.hit([-17, 85, 300], [0, 0, -1]), x = P.pose()['Right finger'][12]; ok('finds a finger', /finger/i.test(g?.part), g?.part); P.grab([-17, 85, 300], [0, 0, -1]); run(P, 1, t => P.drag([-17 - 8 * t, 85, 300], [0, 0, -1])); ok('pulling one finger moves the other', P.pose()['Right finger'][12] - x > 3 && P.pose()['Left finger'][12] < -3, `${P.pose()['Left finger'][12].toFixed(1)} and ${P.pose()['Right finger'][12].toFixed(1)} mm`); P.release(); const c = P.controls[0].value; run(P, 1); ok('and the slider follows', c < 45, c + '%'); P.dispose()
}

if (want('clamp')) {
  console.log('clamp'); const P = await make('clamp'); run(P, 1); P.setControl('tighten', 100); run(P, 2.5); const N = P.readout().pressN; ok('grips the desk', N > 30 && N < 60, `${N} N`)
  const hold = P.pose().Frame; P.grab([-49, -300, -33], [0, 1, 0]); run(P, 1.5, () => P.drag([-49, -300, -33 - 30], [0, 1, 0])); const f = P.held().newtons; ok('holds a pull on the hook', dist(hold, P.pose().Frame) < 6, `${f.toFixed(1)} N, moved ${dist(hold, P.pose().Frame).toFixed(2)} mm`); P.release()
  P.setControl('tighten', 0); run(P, 2.5); P.grab([-49, -300, -33], [0, 1, 0]); run(P, 1, t => P.drag([-49 - t * 200, -300, -33], [0, 1, 0])); P.release(); run(P, 2); ok('comes off when loose', at(P.pose().Frame, [0, 0, 0])[2] < -40)
  P.reset(); const a = total(() => ang(P.pose()['M8 bolt'])); a(); ok('knob found from below', P.grab([40, 0, -200], [0, 0, 1])?.part === 'M8 bolt'); run(P, 2, t => { const q = t * Math.PI / 2; P.drag([31 + 9 * Math.cos(q), 9 * Math.sin(q), -200], [0, 0, 1]); a() }); ok('turning the knob by hand raises the pad', a() > 120 && P.pose().Pad[14] > .3, `${a().toFixed(0)} degrees, pad up ${(P.pose().Pad[14] - P.pose().Frame[14]).toFixed(2)} mm`); P.dispose()
}

if (want('box')) {
  console.log('box'); const P = await make('box'); run(P, 1); ok('rests', !P.awake); P.grab([0, 0, 300], [0, -.0001, -1]); P.release()
  P.grab([0, -300, 22.5], [0, 1, 0]); let max = 0; run(P, .8, t => { P.drag([0, -300, 22.5 + 12 * t], [0, 1, 0]); max = Math.max(max, P.held().newtons) }); ok('a gentle pull lifts the whole box', !P.events.some(e => e.type === 'off'), `${max.toFixed(1)} N`); P.release(); run(P, 1); P.reset()
  P.grab([0, -300, 22.5], [0, 1, 0]); run(P, .6, t => P.drag([0, -300, 22.5 + 600 * t], [0, 1, 0])); ok('a hard pull takes the lid off', P.events.some(e => e.type === 'off' && e.part === 'Lid')); P.release(); run(P, 5); const l = P.pose().Lid, c = P.pose().Case; ok('lid and case are now two things', dist(at(l, [0, 0, 0]), at(c, [0, 0, 0])) > 5 && finite(P)); ok('both at rest', !P.awake)
  P.reset(); P.drop(1000); run(P, 5); ok('a metre drop', P.readout().height < 1 && !P.awake, `about ${P.readout().impactG} g`); for (const w of ['ball', 'block', 'ramp', 'crate stack']) P.spawn(w); run(P, 3); ok('spawned things behave', P.props().length === 9 && finite(P) && P.props().every(q => q.matrix[14] > -1)); P.dispose()
}

// ---------- designs that say nothing about physics ----------
if (!only) {
  console.log('no sim field'); const strip = async (id, more) => make(id, { sim: undefined, ...more })
  let P = await strip('rover'); ok('wheels are found', P.controls[0]?.type === 'stick' && P.mount === 'free'); P.setControl('drive', { x: 0, y: 1 }); run(P, 1.5); ok('and drive', P.readout().forward > 60, P.readout().forward + ' mm/s'); P.dispose()
  P = await strip('gripper'); ok('machines stand on a table', P.mount === 'table' && P.controls.map(c => c.type).join() === 'slider,toggle'); P.setControl('run', true); let lo = 0, hi = 0; run(P, 8, () => { const x = P.pose()['Left finger'][12]; lo = Math.min(lo, x); hi = Math.max(hi, x) }); ok('run plays the whole motion', lo < -10.5 && hi > 13, `${lo.toFixed(1)} to ${hi.toFixed(1)} mm`); P.dispose()
  const D = (code, sim) => { const r = core.run(code, {}); return createPhysics({ parts: r.parts.map(p => core.meshPart(p)), motion: r.motion, sim: sim ?? r.sim }) }
  P = await D(`return {parts:[{name:'Base',shape:cyl(30,8)},{name:'Turret',shape:cyl(20,10,{at:[0,0,8.3]})},{name:'Arm',shape:box(60,8,8,{at:[25,0,19]})}],motion:[{type:'swing',parts:['Turret','Arm'],axis:'Z',amount:40,period:3},{type:'swing',parts:['Arm'],axis:'Y',at:[0,0,23],amount:20,period:2}]}`); ok('pan and tilt: two joints, two sliders', P.controls.filter(c => c.type === 'slider').length === 2); P.setControl('move', 100); P.setControl('move2', 100); run(P, 3); near('pan', ang(P.pose().Turret), 40, 1); ok('tilt rides on the pan', finite(P) && Math.abs(P.pose().Arm[2]) > .3 && slip(P) < .5); P.dispose()
  P = await D(`return {parts:[{name:'Body',shape:box(80,40,20,{at:[0,0,12]})},{name:'Front wheels',shape:cyl(12,8,{at:[25,22,12],axis:'Y'}).add(cyl(12,8,{at:[25,-30,12],axis:'Y'}))},{name:'Wheel A',shape:cyl(12,8,{at:[-25,22,12],axis:'Y'})},{name:'Wheel B',shape:cyl(12,8,{at:[-25,-30,12],axis:'Y'})}],motion:[{type:'spin',parts:['Front wheels'],axis:'Y',at:[25,0,12],rpm:60},{type:'spin',parts:['Wheel A','Wheel B'],axis:'Y',at:[-25,0,12],rpm:60}]}`); ok('a four-wheeled car drives', P.controls[0]?.type === 'stick'); P.setControl('drive', { x: 0, y: 1 }); run(P, 2); near('at wheel speed, mm/s', P.readout().forward, 2 * Math.PI * 12, 8); P.dispose()
  P = await D(`return {parts:[{name:'Platter',shape:cyl(40,5)}],motion:[{type:'spin',parts:['Platter'],axis:'Z',rpm:12}]}`); run(P, 2); near('nothing but a moving part', P.readout().rpm[0], 12, .3); P.dispose()
  P = await D(`return box(20,20,20,{at:[0,0,5]})`); run(P, 1); ok('one plain part', P.controls.length === 0 && !P.awake); ok('grab, throw, dispose', P.grab([0, 0, 90], [0, 0, -1])?.part === 'Part'); P.dispose(); ok('safe after dispose', P.step(.1) === false)
  // the sim field itself
  const names = ['Pad']; ok('cleanSim keeps good fields', JSON.stringify(cleanSim({ mount: 'desk', desk: { top: 40, thick: 25, edge: 8 }, rpm: '90', controls: [{ part: 'Pad', label: 'Tighten', flip: 1 }, { part: 'Nope' }], props: [{ kind: 'block', size: [1, 2, 3], at: [0, 0, 0] }, { kind: 'gun', size: 3 }, { kind: 'ball', size: NaN }] }, names)) === JSON.stringify({ mount: 'desk', rpm: 90, desk: { top: 40, thick: 25, edge: 8 }, controls: [{ part: 'Pad', label: 'Tighten' }], props: [{ kind: 'block', size: [1, 2, 3], at: [0, 0, 0] }] }))
  ok('cleanSim drops nonsense', [null, 4, [], 'x', {}, { mount: 'moon' }, { mount: 'desk' }, { props: 'x' }, { controls: [null], snap: [{}] }].every(s => cleanSim(s, names) === null)); ok('validateDesign unchanged', !('sim' in validateDesign({ code: 'return box(1,1,1)' })))
}

// ---------- same inputs, same result; any frame rate; slow devices ----------
if (!only) {
  console.log('time'); const play = async (dts) => { const P = await make('rover', { scene: 'crates' }); P.setControl('drive', { x: .2, y: 1 }); for (let i = 0; i < 180; i++) P.step(dts[i % dts.length]); const r = JSON.stringify([P.pose(), P.props().map(p => p.matrix)]); P.dispose(); return r }
  ok('deterministic', await play([1 / 60]) === await play([1 / 60]))
  const P = await make('rover'); P.setControl('drive', { x: 0, y: 1 }); for (let i = 0; i < 20; i++) P.step(1 / 60); let prev = P.pose().Tray[12], jerk = 0, was = null; for (let i = 0; i < 100; i++) { P.step(1 / 144); const x = P.pose().Tray[12], v = x - prev; if (was !== null) jerk = Math.max(jerk, Math.abs(v - was)); was = v; prev = x } ok('smooth at 144 frames per second', jerk < .25, `${jerk.toFixed(3)} mm step-to-step change`)
  const t = P._.root.T.p[0], c = cpu(); P.step(5); ok('a long pause does not run away', (P._.root.T.p[0] - t) / .02 < 30, `${(cpu() - c).toFixed(1)} ms`); P.dispose()
}
console.log(bad ? `${bad} of ${n} failed` : `${n} physics checks passed`); process.exit(bad ? 1 : 0)
