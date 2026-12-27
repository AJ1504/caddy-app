// "Try it": the design as a real thing on a table, which you can push, pull, drive, drop and run.
//
// createPhysics({parts, motion, sim, scene, onEvent}) -> Promise. parts and motion are what kernel.build() returns, scene is
// an id from scenes.js. Everything outside is in mm, seconds, newtons, and the design's own coordinates.
//
// `sim` is optional. Design code returns it beside motion: return {parts, motion, sim}. All of its fields are optional too:
//   mount    'free' stands on the table | 'table' screwed to it | 'desk' hangs on a desk edge. Default: things with moving
//            parts are 'table' unless they stand on wheels; the rest is 'free'.
//   desk     {top, thick, edge}  only with mount 'desk': height of the desk's top, its thickness, and the x where it starts
//            (it goes on towards +X).
//   drive    'stick' | 'none'. Wheels that touch the ground are found by themselves; 'none' keeps them from being driven.
//   rpm      top speed of the wheels or the motor.
//   lift     mm. A design on the table can be raised this far, to pick things up.
//   controls [{part, label, flip, force}]  names the slider that moves this part. flip swaps its ends. force: newtons.
//   snap     [{part, force}]  a press-fit part that comes off when pulled harder than this many newtons.
//   props    [{kind:'block'|'ball'|'ramp', size, at, fixed, color}]  things to try it on. size [w,d,h], or a radius. at is the
//            middle of the underside. See scenes.js.
//
// How it stays together: every set of geared joints is one number (physics-plan.js). Rapier solves contacts, motors and
// joints; after each step the bodies of a machine are put back on the exact place that number gives, with the speed that
// keeps the momentum. So nothing drifts, gears hold their ratio from either side, and the picture is always exact.
import { crossings } from '../kernel/mesh.js'
import { planMachine } from './physics-plan.js'
import { convexPieces, roundParts, fromY, weigh, weighAll, principal, gripOf, isRubber, treeOf } from './physics-shape.js'
import { scenes, spawnables, meshOf, rampPoints } from './scenes.js'

const S = 0.02, H = 1 / 120, CAP = 8                // 1 engine unit is 50 mm; masses in grams; at most CAP steps per frame
const NEWTON = 1e6 * S, G9 = 9810 * S, RAD = Math.PI / 180, HAND = 30 // N, about what fingers do
const GRAV = { earth: 1, moon: .165, none: 0 }
const MACHINE = 0x00010006, LOOSE = 0x00020007, AWAY = 0x00040002, APART = 0x00040007 // who touches whom: a machine never touches itself

let engine; const load = () => engine ??= import('@dimforge/rapier3d-compat').then(async m => { const R = m.World ? m : m.default; await R.init(); return R }).catch(e => { engine = null; throw e })

// ---------- small maths: vectors are arrays, turns are quaternions [x,y,z,w] ----------
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mulS = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = a => Math.hypot(a[0], a[1], a[2])
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]
const qconj = q => [-q[0], -q[1], -q[2], q[3]], turnV = (q, v) => { const t = mulS(cross(q, v), 2), c = cross(q, t); return [v[0] + q[3] * t[0] + c[0], v[1] + q[3] * t[1] + c[1], v[2] + q[3] * t[2] + c[2]] }
const qaxis = (u, a) => { const s = Math.sin(a / 2); return [u[0] * s, u[1] * s, u[2] * s, Math.cos(a / 2)] }, qnorm = q => { const l = Math.hypot(...q) || 1; return q.map(v => v / l) }
const qx = u => { const k = 1 + u[0]; return k < 1e-6 ? [0, 0, 1, 0] : qnorm([0, -u[2], u[1], k]) } // turns X to u
const slerp = (a, b, t) => { const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1; return qnorm(a.map((v, i) => v * (1 - t) + b[i] * s * t)) } // steps are tiny, so a straight blend is exact enough
const ident = { q: [0, 0, 0, 1], p: [0, 0, 0] }, place = (A, B) => ({ q: qmul(A.q, B.q), p: add(turnV(A.q, B.p), A.p) }), at = (A, x) => add(turnV(A.q, x), A.p), back = (A, x) => turnV(qconj(A.q), sub(x, A.p))
const matrix = ({ q: [x, y, z, w], p }) => [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, p[0] / S, p[1] / S, p[2] / S, 1]
const V = a => ({ x: a[0], y: a[1], z: a[2] }), Q = a => ({ x: a[0], y: a[1], z: a[2], w: a[3] }), A3 = v => [v.x, v.y, v.z], A4 = q => [q.x, q.y, q.z, q.w], clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mm = a => mulS(a, S)
const quatOf = m => { const [a, b, c, d, e, f, g, h, i] = m, t = a + e + i; return qnorm(t > 0 ? [f - h, g - c, b - d, 1 + t] : a > e && a > i ? [1 + a - e - i, b + d, c + g, f - h] : e > i ? [b + d, 1 + e - a - i, f + h, g - c] : [c + g, f + h, 1 + i - a - e, b - d]) }
function solve(M, B, n) { // symmetric positive M (n x n, row lists); B is a list of right-hand sides, solved in place
  for (let j = 0; j < n; j++) { let d = M[j][j]; for (let k = 0; k < j; k++) d -= M[j][k] ** 2; d = Math.sqrt(Math.max(d, 1e-12)); M[j][j] = d; for (let i = j + 1; i < n; i++) { let s = M[i][j]; for (let k = 0; k < j; k++) s -= M[i][k] * M[j][k]; M[i][j] = s / d } }
  for (const b of B) { for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= M[i][k] * b[k]; b[i] = s / M[i][i] } for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let k = i + 1; k < n; k++) s -= M[k][i] * b[k]; b[i] = s / M[i][i] } }
  return B
}

// Where a chain of joints puts things, relative to the frame, and how that changes with each dof: [dof, turning, speed at the origin].
function follow(chain, phi, dofs, twists) {
  let T = ident
  for (const e of chain) {
    const d = dofs[e.dof], v = d.q(e, phi[e.dof]), k = twists ? d.dq(e, phi[e.dof]) : 0, u = turnV(T.q, e.axis)
    if (e.type === 'slide') { if (twists) twists.push([e.dof, [0, 0, 0], mulS(u, k)]); T = { q: T.q, p: add(T.p, u, v) } }
    else { if (twists) { const w = mulS(u, k); twists.push([e.dof, w, cross(at(T, e.at_), w)]) } const q = qaxis(e.axis, v); T = place(T, { q, p: sub(e.at_, turnV(q, e.at_)) }) }
  }
  return T
}

export async function createPhysics({ parts, motion = [], sim, scene = 'table', onEvent } = {}) {
  const R = await load(); sim = sim || {}
  const tell = (type, more) => { try { onEvent?.({ type, ...more }) } catch (e) { console.error(e) } }
  const plan = planMachine(parts, motion, sim, S), { dofs, mount, wheels } = plan
  for (const d of dofs) for (const e of d.es) e.at_ = mm(e.at)
  const bounds = { min: [0, 1, 2].map(k => Math.min(...parts.map(p => p.box.min[k]))), max: [0, 1, 2].map(k => Math.max(...parts.map(p => p.box.max[k]))) }
  const desk = mount === 'desk' && sim.desk, ground = desk ? Math.min(plan.ground, desk.top - desk.thick) - 90 : plan.ground
  const snaps = new Map((sim.snap || []).map(s => [s.part, s.force || 12]))

  // ---------- shapes: worked out once, kept for every reset ----------
  let scratch = new R.World(V([0, 0, 0]))
  const hullVolume = p => { const d = p.length > 3 && R.ColliderDesc.convexHull(Float32Array.from(p.flatMap(q => q.slice(0, 3)))); if (!d) return 0; const c = scratch.createCollider(d), v = c.volume(); scratch.removeCollider(c, false); return v }
  const drives = wheels.length > 0
  let breath = performance.now()
  for (const b of plan.bodies) {
    b.shapes = []
    for (const o of b.parts) {
      const { part, chain } = o; o.w = weigh(part); o.shapes = []
      const spin = [...chain].reverse().find(e => e.type !== 'slide'), mu = drives && !b.chain.length && !isRubber(part.name) ? .22 : spin?.wheel && !b.parts.some(q => isRubber(q.part.name)) ? .9 : gripOf(part.name, b.chain.length > 0)
      const round = spin && roundParts(part, spin.axis, spin.at)
      if (round) for (const c of round) o.shapes.push({ mu, make: () => { const m = add(spin.at_, spin.axis, (c.from + c.to) / 2 * S), q = fromY(spin.axis); return R.ColliderDesc.cylinder((c.to - c.from) / 2 * S, c.r * S).setTranslation(...m).setRotation(q) } })
      else {
        const s = part.box, cased = part.kind === 'bought' && b.parts.some(q => q.part.kind !== 'bought' && !snaps.has(q.part.name) && s.min.every((v, k) => v >= q.part.box.min[k] - .1 && s.max[k] <= q.part.box.max[k] + .1))
        if (!cased) for (const p of convexPieces(part, hullVolume, part.kind === 'bought' ? 3 : 12)) { const f = p.pts && Float32Array.from(p.pts.flat(), v => v * S); o.shapes.push({ mu, make: () => (f && R.ColliderDesc.convexHull(f)) || R.ColliderDesc.cuboid(...(p.size || [1, 1, 1]).map(v => v / 2 * S)).setTranslation(...mm(p.mid || p.pts[0])) }) }
      }
      if (performance.now() - breath > 30) { await new Promise(r => setTimeout(r)); breath = performance.now() } // keep the page alive
    }
    // A joint with no part of its own still needs some weight to be solvable.
    b.mass = b.parts.length ? weighAll(b.parts.map(o => o.w)) : null
  }
  scratch.free(); scratch = null
  for (const b of plan.bodies) if (!b.mass) { const near = plan.bodies.find(c => c !== b && c.mass && (!b.chain.length || c.parent === b)) || plan.bodies.find(c => c.mass); b.mass = { mass: near.mass.mass * .3, com: near.mass.com, I: near.mass.I.map(v => v * .3) } }
  const total = plan.bodies.reduce((s, b) => s + b.mass.mass, 0)
  // Far points of every part, for finding its lowest one.
  const tips = o => o.tips ??= (() => { const { v } = o.part, out = []; for (let i = 0; i < 26; i++) { const z = 1 - (2 * i + 1) / 26, r = Math.sqrt(1 - z * z), d = [r * Math.cos(i * 2.4), r * Math.sin(i * 2.4), z]; let b = 0, m = -Infinity; for (let j = 0; j < v.length; j += 3) { const q = v[j] * d[0] + v[j + 1] * d[1] + v[j + 2] * d[2]; if (q > m) { m = q; b = j } } out.push([v[b] * S, v[b + 1] * S, v[b + 2] * S]) } return out })()

  // ---------- controls ----------
  const controls = [], act = [] // act[k]: what the dof k is being asked to do
  const reachOf = (d, k) => Math.max(1e-3, ...plan.bodies.filter(b => b.chain.some(e => e.dof === k)).map(b => { const t = []; follow(b.chain, dofs.map(x => x.start), dofs, t); let v = [0, 0, 0], w = [0, 0, 0]; for (const [g, a, o] of t) if (g === k) { w = add(w, a); v = add(v, o) } const far = b.parts.length ? Math.max(...b.parts.flatMap(o => tips(o).map(p => len(add(v, cross(w, p)))))) : 0; return Math.max(len(add(v, cross(w, mm(b.mass.com)))), far * .6) }))
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), free = s => { let id = s || 'move', n = 2; while (controls.some(c => c.id === id)) id = s + n++; return id }
  if (drives) controls.push({ id: 'drive', type: 'stick', label: 'Drive', value: { x: 0, y: 0 } })
  const forward = drives ? (() => { const e = wheels[0], f = cross(e.axis, [0, 0, 1]), l = Math.hypot(f[0], f[1]) || 1; return mulS([f[0], f[1], 0], Math.sign(e.rpm) / l) })() : [1, 0, 0]
  const middle = plan.bodies[0].mass.com
  dofs.forEach((d, k) => {
    d.reach = reachOf(d, k); d.speed = d.kind === 'turn' ? Math.abs(d.rate) : (d.max - d.min) / .7
    if (d.wheel) { const e = d.wheel, own = plan.bodies.find(b => b.chain.includes(e) && b.parts.length)?.mass.com || e.at, left = cross([0, 0, 1], forward), rate = e.rpm * 6 * RAD, s = Math.sign(dot(cross(e.axis, [0, 0, 1]), forward)) || 1, side = dot(sub(own, middle), left); d.side = Math.abs(side) < 3 ? 0 : Math.sign(side); d.sign = s; d.top = (sim.rpm || Math.max(60, Math.abs(rate) * 30 / Math.PI)) * Math.PI / 30; return }
    const own = (sim.controls || []).find(c => c.part && d.es.some(e => e.parts.includes(c.part))); d.own = own
    if (d.kind === 'turn') { d.ctl = { id: free('motor'), type: 'speed', label: own?.label || 'Motor', unit: 'rpm', max: Math.round(Math.max(sim.rpm || 0, clamp(d.rpm * 3, 40, 3000))) }; d.ctl.min = -d.ctl.max; d.ctl.value = +d.rpm.toPrecision(3); controls.push(d.ctl) }
    else {
      d.flip = !!own?.flip; d.over = d.screw ? Math.max(4 * S / Math.max(1e-6, Math.max(...d.es.filter(e => e.type === 'slide').map(e => Math.abs(d.dq(e, d.start))))), 0) : 0 // a screw can press on past where it was drawn
      d.pct = f => { const u = (f - d.min) / (d.max + d.over - d.min) * 100; return d.flip ? 100 - u : u }; d.phi = p => d.min + (d.flip ? 100 - p : p) / 100 * (d.max + d.over - d.min)
      d.ctl = { id: free(own?.label ? slug(own.label) : 'move'), type: 'slider', label: own?.label || 'Move', min: 0, max: 100, unit: '%', value: Math.round(d.pct(d.start)) }; controls.push(d.ctl)
      if (!own) { d.run = { id: free('run'), type: 'toggle', label: 'Run', value: false }; controls.push(d.run) }
    }
  })
  if (mount === 'table' && sim.lift > 0) controls.push({ id: 'lift', type: 'slider', label: 'Lift', min: 0, max: sim.lift, unit: 'mm', value: 0 })
  const lift = controls.find(c => c.id === 'lift'), first = controls.map(c => structuredClone(c.value))

  // A motor with its gears is hard to budge: it feels as heavy as its strength allows. Without this, light fingers rattle.
  dofs.forEach((d, k) => { if (d.kind === 'servo') for (const b of plan.bodies) if (b.chain.some(e => e.dof === k)) { const out = b.rel.some(e => e.type === 'slide') || !d.es.some(e => e.type === 'slide'); b.out = out; if (out) b.heavy = clamp((d.own?.force || 8) / 60 * 1e3 / b.mass.mass, 1, mount === 'table' ? 60 : 3) } })

  // ---------- the world ----------
  let world, arts, root, table, things, tilt = 0, grav = 'earth', acc = 0, still = 0, awake = true, hand = null, impact = 0, landing = null, wasTipped = false, clock = 0, seq = 0, extra = [], sceneId = scene
  const homeOf = new Map(plan.bodies.flatMap(b => b.parts.map(o => [o.part.name, o])))
  const gravity = () => { const g = G9 * GRAV[grav], t = tilt * RAD; return [Math.sin(t) * g, 0, -Math.cos(t) * g] }
  const wake = () => { if (!awake) { awake = true; acc = 0 } still = 0 }

  // One solid thing or one machine. unit[0] is its frame; the others hang on it by joints.
  function assemble({ frame, others = [], dof = [], fixed = false, pose = ident, groups, id, prop, ccd }) {
    const art = { id, prop, fixed, dof, n: dof.length, T: pose, v: [0, 0, 0], w: [0, 0, 0], phi: dof.map(d => d.start), rate: dof.map(() => 0), want: dof.map(() => 0), power: dof.map(() => 0), hold: dof.map(() => false), press: dof.map(() => 0), units: [], held: false }
    for (const b of [frame, ...others]) {
      const extra = b.heavy || 1, m = { mass: b.mass.mass * extra, com: b.mass.com, I: b.mass.I.map(v => v * extra) }, pr = principal(m.I), com = mm(m.com), T = place(pose, b === frame ? ident : follow(b.chain, art.phi, dof))
      const base = b === frame && fixed ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.dynamic().setAdditionalMassProperties(m.mass, V(com), V(pr.I.map(v => Math.max(v * S * S, m.mass * 2e-4))), Q(quatOf(pr.m)))
      const rb = world.createRigidBody(base.setTranslation(...T.p).setRotation(Q(T.q)).setCanSleep(false).setCcdEnabled(!!ccd).setGravityScale(1 / extra))
      const u = { b, rb, com, m: m.mass, pr: pr.I.map(v => Math.max(v * S * S, m.mass * 2e-4)), pq: quatOf(pr.m), cols: new Map(), T }
      for (const o of b.parts) u.cols.set(o.part?.name ?? id, o.shapes.map(s => { const c = world.createCollider(s.make().setDensity(0).setFriction(s.mu).setRestitution(s.bounce ?? .12).setCollisionGroups(groups).setFrictionCombineRule(R.CoefficientCombineRule.Multiply).setRestitutionCombineRule(R.CoefficientCombineRule.Max), rb); return c }))
      art.units.push(u); b.unit = u
    }
    for (const u of art.units.slice(1)) {
      const b = u.b, P = u.parent = b.parent === frame ? art.units[0] : b.parent.unit, one = b.rel.length === 1 && b.rel[0]
      u.simple = !!one
      const slide = one ? one.type === 'slide' : (() => { const t = []; follow(b.rel, art.phi, dof, t); return Math.hypot(...t.reduce((s, x) => add(s, x[1]), [0, 0, 0])) < 1e-6 })()
      u.slide = slide; const a = V(one ? one.at_ : u.com), x = V(one ? one.axis : [1, 0, 0])
      u.joint = world.createImpulseJoint(slide ? R.JointData.prismatic(a, a, x) : R.JointData.revolute(a, a, x), P.rb, u.rb, true); u.joint.setContactsEnabled(false); u.lead = b.out || (dof[b.rel[0].dof].kind === 'turn' && b.rel.some(e => e === dof[e.dof].lead)); const n = b.out ? others.filter(q => q.out && q.rel[0].dof === b.rel[0].dof).length : 1; u.share = u.lead ? 1 / n : .25
    }
    arts.push(art); art.last = snap(art); return art
  }
  const snap = a => ({ T: a.T, phi: [...a.phi] })

  function addProp(p, id) {
    const t = p.kind || 'block', c = mesh => ({ id, mesh, color: p.color || '#ffb000' }), z = t === 'block' ? p.size[2] / 2 : t === 'ball' ? p.size : 0
    let vol, I; if (t === 'ball') { vol = 4 / 3 * Math.PI * p.size ** 3; const i = .4 * p.size ** 2; I = [i, i, i, 0, 0, 0] } else { const [x, y, h] = p.size; vol = x * y * h; I = [(y * y + h * h) / 12, (x * x + h * h) / 12, (x * x + y * y) / 12, 0, 0, 0] }
    const mass = vol * 1e-3 * (p.density || .6), mu = p.friction ?? .7, bounce = p.bounce
    const make = () => t === 'ball' ? R.ColliderDesc.ball(p.size * S) : t === 'ramp' ? R.ColliderDesc.convexHull(Float32Array.from(rampPoints(p.size, 12).flat(), v => v * S)) : R.ColliderDesc.cuboid(...p.size.map(v => v / 2 * S))
    const pose = { q: qaxis([0, 0, 1], (p.yaw || 0) * RAD), p: mm([p.at[0], p.at[1], p.at[2] + z]) }, small = Math.min(...[p.size].flat())
    const frame = { chain: [], parts: [{ shapes: [{ mu, bounce, make }] }], mass: { mass, com: [0, 0, 0], I: I.map(v => v * mass) } }
    const thing = c(p.mesh ??= meshOf(p)); thing.size = p.size; thing.art = assemble({ frame, fixed: !!p.fixed || t === 'ramp', pose, groups: LOOSE, id, prop: thing, ccd: small < 25 && !p.fixed }); things.push(thing); return thing
  }

  function boot() {
    world?.free(); world = new R.World(V(gravity())); world.timestep = H; world.numSolverIterations = 6; world.numInternalPgsIterations = 4; world.lengthUnit = .5; world.integrationParameters.contact_natural_frequency = 200; world.maxCcdSubsteps = 2
    arts = []; things = []; hand = null; acc = 0; still = 0; awake = true; impact = 0; landing = null; wasTipped = false; clock = 0; seq = 0
    table = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0, 0, ground * S))
    world.createCollider(new R.ColliderDesc(new R.HalfSpace(V([0, 0, 1]))).setFriction(1).setFrictionCombineRule(R.CoefficientCombineRule.Multiply).setCollisionGroups(LOOSE), table)
    root = assemble({ frame: plan.bodies[0], others: plan.bodies.slice(1), dof: dofs, fixed: mount === 'table', groups: MACHINE, id: 'design' })
    act.length = 0; dofs.forEach(d => act.push({ to: d.start, run: 0, speed: 0 }))
    controls.forEach((c, i) => { c.value = structuredClone(first[i]) })
    if (desk) addProp({ kind: 'block', size: [170, 200, desk.thick], at: [desk.edge + 85, 0, desk.top - desk.thick], fixed: true, color: '#d9b382', friction: 1 }, 'desk')
    ;(sim.props || []).forEach((p, i) => addProp({ ...p, at: p.at || [bounds.max[0] + 40, 0, ground] }, `prop-${i + 1}`))
    const sc = scenes.find(s => s.id === sceneId) || scenes[0]; if (!desk) sc.props(bounds).forEach((p, i) => addProp({ ...p, at: add(p.at, [0, 0, ground]) }, `${sc.id}-${i + 1}`))
    extra.length = 0
  }

  // ---------- a machine as a handful of numbers: its frame's motion plus one speed per dof ----------
  // Each unit's motion is J u: columns are [turning, speed of its centre]. u = [frame speed, frame turning, dof speeds].
  function shape(a) {
    const F = a.units[0], c0 = a.c0 = at(a.T, F.com)
    for (const u of a.units) {
      const t = []; u.L = u === F ? ident : follow(u.b.chain, a.phi, a.dof, t); u.T = place(a.T, u.L); u.c = at(u.T, u.com); u.tw = t
      u.iq = qmul(u.T.q, u.pq); u.J = jac(a, t, u.c, c0)
    }
  }
  function jac(a, t, x, c0) { // columns that say how the point x of something with twists t moves
    const J = [], r = sub(x, c0), o = back(a.T, x)
    if (!a.fixed) for (let k = 0; k < 6; k++) { const e = [0, 0, 0]; e[k % 3] = 1; J.push(k < 3 ? [[0, 0, 0], e] : [e, cross(e, r)]) }
    for (let k = 0; k < a.n; k++) { let w = [0, 0, 0], v = [0, 0, 0]; for (const [g, tw, tv] of t) if (g === k) { w = add(w, tw); v = add(v, tv) } J.push([turnV(a.T.q, w), turnV(a.T.q, add(v, cross(w, o)))]) }
    return J
  }
  const spinI = (u, w) => { const l = turnV(qconj(u.iq), w); return turnV(u.iq, [l[0] * u.pr[0], l[1] * u.pr[1], l[2] * u.pr[2]]) }
  function massOf(a) {
    const n = (a.fixed ? 0 : 6) + a.n, M = Array.from({ length: n }, () => new Array(n).fill(0))
    for (const u of a.units) { if (a.fixed && u === a.units[0]) continue; const Iw = u.J.map(j => spinI(u, j[0])); for (let i = 0; i < n; i++) for (let k = 0; k <= i; k++) M[i][k] += u.m * dot(u.J[i][1], u.J[k][1]) + dot(u.J[i][0], Iw[k]) }
    for (let i = 0; i < n; i++) M[i][i] = M[i][i] * (1 + 1e-9) + 1e-9
    return M
  }
  const uOf = a => a.fixed ? [...a.rate] : [...a.v, ...a.w, ...a.rate]
  const setU = (a, u) => { if (a.fixed) a.rate = u; else { a.v = u.slice(0, 3); a.w = u.slice(3, 6); a.rate = u.slice(6) } }
  const along = (J, u, k) => { const o = [0, 0, 0]; for (let i = 0; i < J.length; i++) { const c = J[i][k], s = u[i]; o[0] += c[0] * s; o[1] += c[1] * s; o[2] += c[2] * s } return o }

  // Pulls or pushes with the impulse f(J M^-1 J^T, speed) at the point x of a chain.
  function push(a, chain, x, f) {
    const t = []; follow(chain, a.phi, a.dof, t); const J = jac(a, t, x, a.c0 ?? at(a.T, a.units[0].com)), n = J.length, u = uOf(a); let v = along(J, u, 1); if (a.fixed) v = add(v, a.v)
    const X = n ? solve(massOf(a), [0, 1, 2].map(k => J.map(j => j[1][k])), n) : [[], [], []], K = [0, 1, 2].map(i => [0, 1, 2].map(k => J.reduce((s, j, c) => s + j[1][i] * X[k][c], 0)))
    const p = f(K, v); setU(a, u.map((q, i) => q + X[0][i] * p[0] + X[1][i] * p[1] + X[2][i] * p[2])); return p
  }

  const tops = () => { // turn the controls into a wanted speed (rad/s or units/s) and a force limit for every dof
    const stick = controls[0]?.id === 'drive' ? controls[0].value : null
    dofs.forEach((d, k) => {
      const a = act[k], ramp = (to, rate) => a.speed += clamp(to - a.speed, -rate * H, rate * H); root.hold[k] = false
      if (d.screw && hand?.art === root && hand.dof.has(k) && hand.turns) { // fingers on a screw: it turns as far as they do, and never slips back
        const t = [], T = place(root.T, follow(hand.chain, root.phi, dofs, t)), o = back(root.T, at(T, hand.local)); let j = [0, 0, 0]; for (const [g, w, v] of t) if (g === k) j = add(j, add(v, cross(w, o)))
        const e = sub(hand.to, at(T, hand.local)), J = turnV(root.T.q, j), top = d.speed * 2; root.want[k] = clamp(dot(J, e) / Math.max(dot(J, J), 1e-9) * 14, -top, top) * (1 - .92 * Math.abs(root.press[k])); root.power[k] = (d.own?.force || 8) * NEWTON * d.reach; root.hold[k] = true; a.to = root.phi[k]; a.speed = 0; return
      }
      if (hand?.art === root && hand.dof.has(k) && !(d.screw && !hand.turns)) { // the hand is stronger: let go and follow it
        a.to = root.phi[k]; a.speed = root.rate[k]; root.want[k] = 0; root.power[k] = root.ease?.[k] || 0; return }
      if (d.wheel) { const y = stick.y, x = stick.x * .6, m = Math.max(1, Math.abs(y) + Math.abs(x)), s = d.side < 0 ? (y - x) / m : d.side > 0 ? (y + x) / m : y; root.want[k] = ramp(s * d.sign * d.top, d.top * 5); root.power[k] = 45 * NEWTON * S; return }
      if (d.kind === 'turn') {
        const v = d.ctl.value; if (v) { root.want[k] = ramp(v / d.rpm * d.rate, Math.abs(d.rate) / d.rpm * Math.max(d.ctl.max, 60) * 2); root.power[k] = (d.own?.force || 8) * NEWTON * d.reach; root.hold[k] = true }
        else { a.speed = root.rate[k]; root.want[k] = 0; root.power[k] = root.ease?.[k] || 0 }
        return
      }
      if (d.run?.value) { a.run += H; a.to = d.at(a.run) } 
      const top = (d.max + d.over - d.min) / (d.over ? 2.4 : .7); root.want[k] = ramp(clamp((a.to - root.phi[k]) * 14, -top, top), top * 12) * (1 - .92 * Math.abs(root.press[k])); root.power[k] = (d.own?.force || 8) * NEWTON * d.reach; root.hold[k] = true
    })
  }

  function tick() {
    clock += H; const g = gravity(), G = world.gravity; G.x = g[0]; G.y = g[1]; G.z = g[2]
    if (lift && root.fixed) { const z = lift.value * S; root.v = [0, 0, clamp((z - root.T.p[2]) * 10, -80 * S, 80 * S)]; if (Math.abs(z - root.T.p[2]) < 1e-5) root.v = [0, 0, 0] }
    for (const a of arts) if (!a.fixed || a.n) shape(a)
    // Free joints rub a little: enough to stop in a second or so.
    if (root.n) { const M = massOf(root), o = root.fixed ? 0 : 6; root.ease = root.rate.map((_, k) => M[o + k][o + k] * (dofs[k].es[0].type === 'slide' ? 2 : 5)) }
    tops()
    if (hand) pull()
    for (const a of arts) {
      if (a.fixed && !a.n && !a.v[2]) continue
      const u = uOf(a); a.u = u
      for (const b of a.units) {
        if (a.fixed && b === a.units[0]) { if (a.v[2]) b.rb.setNextKinematicTranslation(V(add(a.T.p, a.v, H))); continue }
        b.v = add(along(b.J, u, 1), a.fixed ? a.v : [0, 0, 0]); b.w = along(b.J, u, 0); b.rb.setLinvel(V(b.v), true); b.rb.setAngvel(V(b.w), true)
      }
      for (const b of a.units) if (a.n && !(a.fixed && b === a.units[0])) { b.rb.resetForces(true); b.rb.resetTorques(true) }
      for (const b of a.units) if (b.joint) motor(a, b)
    }
    const busy = arts.some(a => a.press.some(p => p)) ? 12 : 6; if (world.numSolverIterations !== busy) world.numSolverIterations = busy
    world.step()
    let fast = 0
    for (const a of arts) {
      if (a.fixed && !a.n && !a.v[2]) continue
      a.last = snap(a); const F = a.units[0], from = a.fixed ? null : a.v
      if (a.n) settle(a); else { a.v = A3(F.rb.linvel()); a.w = A3(F.rb.angvel()) }
      if (a.fixed) a.T = { q: a.T.q, p: add(a.T.p, a.v, H) }; else if (!a.n) a.T = { q: A4(F.rb.rotation()), p: A3(F.rb.translation()) }
      if (!Number.isFinite(a.T.p[0] + a.T.q[3] + a.v[0] + a.rate.reduce((s, v) => s + v, 0)) || Math.hypot(...a.T.p) > 400) { lost(a); return }
      for (const u of a.units.slice(1)) { const T = u.T = place(a.T, follow(u.b.chain, a.phi, a.dof)); const p = A3(u.rb.translation()); a.slip = Math.max(a.slip || 0, len(sub(at(T, u.com), add(turnV(A4(u.rb.rotation()), u.com), p)))); u.rb.setTranslation(V(T.p), false); u.rb.setRotation(Q(T.q), false) }
      fast = Math.max(fast, len(a.v), len(a.w) * .5, ...a.rate.map((r, k) => Math.abs(r) * a.dof[k].reach))
      if (from && a.from === 'design') bump(a, from, g)
      if (!a.fixed && len(a.v) < 8 * S && len(a.w) < .3 && a !== hand?.art && a.units.some(touched)) { a.v = mulS(a.v, .9); a.w = mulS(a.w, .9) } // the last wobble of a thing at rest
    }
    if (snaps.size) unsnap()
    const going = root.want.some((w, k) => Math.abs(w) > .03 * dofs[k].speed && Math.abs(root.press[k]) < .9)
    still = !going && fast < 5 * S && !hand && !controls.some(c => c.type === 'toggle' && c.value) && !dofs.some((d, k) => d.kind === 'turn' && !d.wheel && d.ctl.value) ? still + 1 : 0
    if (still > 45) { awake = false; for (const a of arts) { a.v = [0, 0, 0]; a.w = [0, 0, 0]; a.rate = a.rate.map(() => 0); a.last = snap(a) } tell('rest') }
  }

  // A joint's motor, in the engine's own solver so it pushes honestly against whatever is in the way.
  function motor(a, u) {
    const t = []; const X = follow(u.b.rel, a.phi, a.dof, t); let w = [0, 0, 0], v = [0, 0, 0], k = u.b.rel[0].dof
    for (const [, tw, tv] of t) { w = add(w, tw); v = add(v, tv) }
    let rate
    if (u.simple) rate = dot(u.slide ? v : w, u.b.rel[0].axis)
    else { // several joints in one: line the engine's joint up with the way it moves right now
      const c = at(X, u.com), vc = add(v, cross(w, c)), s = u.slide ? len(vc) : len(w), dir = s > 1e-9 ? mulS(u.slide ? vc : w, 1 / s) : u.dir || [1, 0, 0], q = qx(dir); u.dir = dir; rate = s
      const p = u.slide || s < 1e-9 ? c : add(c, cross(w, vc), 1 / s / s)
      u.joint.setLocalFrame1(V(p), Q(q)); u.joint.setLocalFrame2(V(back(X, p)), Q(qmul(qconj(X.q), q)))
    }
    u.gain = rate; const share = u.share
    // Once it meets something, a motor leans on it with real force, up to its limit, and the thing leans back.
    const F = a.press[k] * a.power[k]; if (F && u.lead && Math.abs(rate) > 1e-6) {
      const f = F * share / rate, T = u.parent.T, dir = turnV(T.q, u.simple ? u.b.rel[0].axis : u.dir), f1 = mulS(dir, f), f2 = mulS(dir, -f), wd = !(a.fixed && u.parent === a.units[0])
      if (u.slide) { u.rb.addForceAtPoint(V(f1), V(u.c), true); if (wd) u.parent.rb.addForceAtPoint(V(f2), V(u.c), true) } else { u.rb.addTorque(V(f1), true); if (wd) u.parent.rb.addTorque(V(f2), true) }
    }
    u.joint.configureMotorVelocity(a.want[k] * rate, 1e5); u.joint.setMotorMaxForce(Math.abs(rate) < 1e-5 ? 50 * NEWTON : a.power[k] * share * (1 - .85 * Math.abs(a.press[k])) / Math.abs(rate))
  }

  // After the engine's step the bodies of a machine disagree a little. Find the one motion of the whole machine that fits:
  // the one that keeps its momentum, except that a motor held back by something it presses on stays held back.
  // Done twice: for the speeds, and for how far things really moved (which also carries the engine's overlap repairs).
  const touched = u => { let hit = false; for (const l of u.cols.values()) for (const c of l) { if (!hit) world.contactPairsWith(c, o => { if (!hit) world.contactPair(c, o, m => { for (let i = 0; i < m.numContacts(); i++) if (m.contactImpulse(i) > 0) hit = true }) }) } return hit }
  function settle(a) {
    const n = (a.fixed ? 0 : 6) + a.n, o = n - a.n, hv = new Array(n).fill(0), hx = new Array(n).fill(0), us = a.fixed ? a.units.slice(1) : a.units
    for (const u of us) {
      const q = qmul(A4(u.rb.rotation()), qconj(u.T.q)), s = q[3] < 0 ? -2 : 2, x = add(turnV(A4(u.rb.rotation()), u.com), A3(u.rb.translation()))
      u.v = A3(u.rb.linvel()); u.w = A3(u.rb.angvel()); u.dx = sub(x, u.c); u.dw = [q[0] * s, q[1] * s, q[2] * s]
      if (a.fixed) { u.v = sub(u.v, a.v); u.dx = add(u.dx, a.v, -H) }
      const L = spinI(u, u.w), D = spinI(u, u.dw); for (let i = 0; i < n; i++) { const j = u.J[i]; hv[i] += u.m * dot(j[1], u.v) + dot(j[0], L); hx[i] += u.m * dot(j[1], u.dx) + dot(j[0], D) }
    }
    const M = massOf(a), [v, x] = solve(M.map(r => [...r]), [[...hv], [...hx]], n), pin = new Map()
    for (let k = 0; k < a.n; k++) if (a.hold[k]) {
      const own = (u, lin, ang, y) => { const j = u.J[o + k], m = u.m * dot(j[1], j[1]) + dot(j[0], spinI(u, j[0])); if (m < 1e-12) return null; let l = lin, w = ang; for (let i = 0; i < n; i++) if (i !== o + k) { l = add(l, u.J[i][1], -y[i]); w = add(w, u.J[i][0], -y[i]) } return [m, (u.m * dot(j[1], l) + dot(j[0], spinI(u, w))) / m] }
      const blend = (l, want) => { l = l.filter(Boolean); const off = Math.max(1e-9, ...l.map(q => Math.abs(q[1] - want))); let s = 0, t = 0; for (const [m, r] of l) { const c = m * (1e-3 + ((r - want) / off) ** 4); s += c * r; t += c } return t > 0 ? s / t : want }
      const kids = a.units.slice(1).filter(u => u.b.chain.some(e => e.dof === k) && touched(u)); if (!kids.length) { a.press[k] = 0; pin.set(o + k, [a.want[k], a.want[k] * H]); continue } // nothing in the way
      const vv = blend(kids.map(u => own(u, u.v, u.w, v)), a.want[k]), xx = blend(kids.map(u => own(u, u.dx, u.dw, x)), a.want[k] * H); pin.set(o + k, [vv, xx])
      const go = a.want[k], lag = Math.abs(go) > .02 * a.dof[k].speed && vv * Math.sign(go) < .5 * Math.abs(go) ? Math.sign(go) : Math.sign(a.press[k]) === Math.sign(go) && Math.abs(go) > 1e-6 ? a.press[k] : 0; a.press[k] += clamp(lag - a.press[k], -.05, .05)
    }
    for (let k = 0; k < a.n; k++) { // the end of a joint's travel
      const d = a.dof[k]; if (d.kind !== 'servo') continue
      const go = pin.get(o + k) || [v[o + k], x[o + k]], lo = d.min, hi = d.max + d.over, f = a.phi[k] + go[1]; if (f < lo) pin.set(o + k, [Math.max(0, go[0]), lo - a.phi[k]]); else if (f > hi) pin.set(o + k, [Math.min(0, go[0]), hi - a.phi[k]])
    }
    if (pin.size) { // those speeds are settled: share the rest of the momentum out over everything else
      const left = [...v.keys()].filter(i => !pin.has(i)), full = i => (j => i > j ? M[i][j] : M[j][i])
      const [p, q] = solve(left.map(i => left.map(full(i))), [0, 1].map(z => left.map(i => { let h = (z ? hx : hv)[i]; for (const [k, y] of pin) h -= full(i)(k) * y[z]; return h })), left.length)
      left.forEach((i, z) => { v[i] = p[z]; x[i] = q[z] }); for (const [k, y] of pin) { v[k] = y[0]; x[k] = y[1] }
    }
    setU(a, v)
    if (!a.fixed) { const F = a.units[0], t = x.slice(3, 6), l = len(t), q = qnorm(qmul(l > 1e-12 ? qaxis(mulS(t, 1 / l), l) : [0, 0, 0, 1], a.T.q)), c = add(F.c, x); a.T = { q, p: sub(c, turnV(q, F.com)) }; F.rb.setTranslation(V(a.T.p), false); F.rb.setRotation(Q(q), false) }
    for (let k = 0; k < a.n; k++) a.phi[k] += x[o + k]
  }

  function lost(a) { tell('lost', { id: a.id }); if (a.prop) { remove(a) } else boot() }
  function remove(a) { if (hand?.art === a) hand = null; for (const u of a.units) world.removeRigidBody(u.rb); arts = arts.filter(b => b !== a); things = things.filter(t => t.art !== a) }

  // Landings. The stop of a hard plastic thing on a desk takes about 2 ms, much less than one step, so the g is an estimate.
  function bump(a, v0, g) {
    const dv = len(sub(a.v, add(v0, g, H))) / S
    if (dv > 120 && !hand && len(v0) / S > 200) { landing ??= { dv: 0, n: 0, v: len(v0) / S }; landing.dv += dv }
    if (landing && ++landing.n > 4) { const G = landing.dv / .002 / 9810; impact = Math.max(impact, G); if (G > 15) tell('land', { g: Math.round(G), speed: Math.round(landing.v) }); landing = null }
  }

  // ---------- hands ----------
  const chainOf = (a, name) => a === root ? homeOf.get(name)?.chain || [] : []
  function pull() {
    if (hand.art === root && snaps.has(hand.part)) brace()
    const h = hand, a = h.art, x = at(place(a.T, follow(h.chain, a.phi, a.dof)), h.local); h.x = x
    if (a === root && h.turns && h.chain.length && dofs[h.chain.at(-1).dof].screw) { h.f = mulS(sub(h.to, x), .3 / S); const l = len(h.f); if (l > h.max) h.f = mulS(h.f, h.max / l); h.n = len(h.f); return }
    const p = push(a, h.chain, x, (K, v) => {
      const inv = (K[0][0] + K[1][1] + K[2][2]) / 3, m = inv > 0 ? 1 / inv : Infinity, k = clamp(m * (2 * Math.PI * 5) ** 2, .3 * NEWTON / S, .9 * NEWTON / S), c = 1.8 * Math.sqrt(k * Math.min(m, k / 400)), y = 1 / (H * (c + H * k)), b = k / (c + H * k)
      const e = sub(x, h.to), r = [0, 1, 2].map(i => -(v[i] + b * e[i])), M = K.map((q, i) => q.map((s, j) => s + (i === j ? y : 0)))
      let [s] = solve(M, [r], 3)
      // That is right for something free to move. When it is stuck, lean in until the whole stretch counts.
      const hope = h.hope, stuck = hope && dot(hope, hope) > 1e-6 ? clamp(1 - dot(v, hope) / dot(hope, hope), 0, 1) : 0; h.stuck = (h.stuck || 0) + clamp(stuck - (h.stuck || 0), -.5, .06)
      s = add(mulS(s, 1 - h.stuck), e, -k * H * h.stuck); const max = h.max * NEWTON * H, l = len(s); if (l > max) s = mulS(s, max / l)
      h.hope = [0, 1, 2].map(i => v[i] + dot(K[i], s)); return s
    })
    if (!a.fixed && !a.n) a.w = mulS(a.w, 1 - 5 * H)
    h.f = mulS(p, 1 / H / NEWTON); h.n = h.n * .8 + len(h.f) * .2
  }
  const worldOf = (a, name, t = 1) => place(t === 1 ? a.T : { q: slerp(a.last.T.q, a.T.q, t), p: add(mulS(a.last.T.p, 1 - t), a.T.p, t) }, a.n ? follow(chainOf(a, name), t === 1 ? a.phi : a.phi.map((f, k) => a.last.phi[k] * (1 - t) + f * t), a.dof) : ident)
  function cast(origin, dir) {
    const l = len(dir), d = mulS(dir, 1 / l); let best = null
    const look = (mesh, T, hit) => { const o = mulS(back(T, mm(origin)), 1 / S), r = turnV(qconj(T.q), d); for (const [t, s] of crossings(treeOf(mesh), ...o, ...r)) if (s < 0) { if (!best || t < best.t) best = { t, ...hit }; break } }
    for (const a of arts) if (!a.prop) for (const u of a.units) for (const o of u.b.parts) if (u.cols.has(o.part.name)) look(o.part, worldOf(a, o.part.name), { art: a, part: o.part.name })
    for (const p of things) look(p.mesh, p.art.T, { art: p.art, prop: p.id })
    return best && { ...best, point: add(origin, d, best.t), d }
  }
  function release() { if (!hand) return; const h = hand; hand = null; wake(); if (root.pinned) pin(false); if (h.art === root) for (const k of h.dof) { const d = dofs[k]; act[k].to = root.phi[k]; if (d.kind === 'servo' && !d.wheel) say(d.ctl, clamp(d.pct(root.phi[k]), 0, 100)) } tell('release', { part: h.part, prop: h.prop }) }
  const say = (c, v) => { v = typeof v === 'number' ? +v.toFixed(1) : v; if (c.value !== v) { c.value = v; tell('control', { id: c.id, value: v }) } }

  // ---------- press-fit parts ----------
  // Pull a lid the way it comes off and your other hand holds the rest, or the whole thing would just come along.
  function pin(on) { const u = root.units[0]; root.fixed = on; root.pinned = on; root.v = [0, 0, 0]; root.w = [0, 0, 0]; u.rb.setBodyType(on ? R.RigidBodyType.KinematicPositionBased : R.RigidBodyType.Dynamic, true); if (!on) u.rb.setAdditionalMassProperties(u.m, V(u.com), V(u.pr), Q(u.pq), true) }
  function brace() {
    if (root.fixed) return; const e = sub(hand.to, at(root.T, hand.local)), o = homeOf.get(hand.part).part.explode || [0, 0, 1], out = turnV(root.T.q, mulS(o, 1 / (len(o) || 1)))
    if (dot(e, out) > 10 * S && dot(e, out) > .8 * len(e)) pin(true)
  }
  function unsnap() {
    if (hand?.art === root && snaps.has(hand.part) && root.units.some(u => u.cols.has(hand.part)) && len(hand.f || [0, 0, 0]) > snaps.get(hand.part)) { if (++hand.pop > 6) off(hand.part) }
    for (const a of arts) if (a.loose) {
      const home = root.T, rel = { q: qmul(qconj(home.q), a.T.q), p: back(home, a.T.p) }, c = a.units[0].com, d = len(sub(at(rel, c), c)) / S, turned = 2 * Math.acos(Math.min(1, Math.abs(rel.q[3]))) / RAD
      if (!a.clear && d > 14) { a.clear = true; for (const l of a.units[0].cols.values()) l.forEach(x => x.setCollisionGroups(APART)) }
      if (d > 32) a.gone = true
      if (a.gone && d < 14 && turned < 25) { on(a); return }
    }
  }
  function reweigh(u) { const m = weighAll([...u.cols.keys()].map(n => homeOf.get(n).w)), pr = principal(m.I); u.com = mm(m.com); u.m = m.mass; u.pr = pr.I.map(v => v * S * S); u.pq = quatOf(pr.m); if (!root.fixed) u.rb.setAdditionalMassProperties(m.mass, V(u.com), V(u.pr), Q(u.pq), true) }
  function off(name) {
    if (root.pinned) pin(false)
    const u = root.units[0], o = homeOf.get(name), spin = root.w, v = root.v, c = at(root.T, mm(o.w.com)), c0 = at(root.T, u.com)
    u.cols.get(name).forEach(x => world.removeCollider(x, false)); u.cols.delete(name); if (u.cols.size) reweigh(u)
    const a = assemble({ frame: { chain: [], parts: [o], mass: o.w }, pose: root.T, groups: AWAY, id: name }); a.loose = name; a.from = 'design'; a.v = root.fixed ? [0, 0, 0] : add(v, cross(spin, sub(c, c0))); a.w = root.fixed ? [0, 0, 0] : [...spin]
    if (hand?.part === name) Object.assign(hand, { art: a, chain: [], dof: new Set() })
    tell('off', { part: name })
  }
  function on(a) {
    const name = a.loose, o = homeOf.get(name), u = root.units[0]; if (hand?.art === a) hand = null
    for (const b of a.units) world.removeRigidBody(b.rb); arts = arts.filter(b => b !== a)
    u.cols.set(name, o.shapes.map(s => world.createCollider(s.make().setDensity(0).setFriction(s.mu).setRestitution(.12).setCollisionGroups(MACHINE).setFrictionCombineRule(R.CoefficientCombineRule.Multiply), u.rb))); reweigh(u); tell('on', { part: name })
  }

  const own = () => arts.filter(a => !a.prop)
  const lowest = () => Math.min(...own().flatMap(a => a.units.flatMap(u => u.b.parts.filter(o => u.cols.has(o.part.name)).flatMap(o => { const T = worldOf(a, o.part.name); return tips(o).map(p => at(T, p)[2]) })))) / S - ground
  const spot = () => { const b = { min: [Infinity, Infinity], max: [-Infinity, -Infinity] }; for (const a of arts) if (a.id !== 'desk') for (const u of a.units) { const p = at(a.T, u.com); const r = a.prop ? Math.max(...[a.prop.size].flat()) / (Array.isArray(a.prop.size) ? 2 : 1) + 6 : Math.max(...bounds.max.map((v, k) => v - bounds.min[k])) / 2; for (let k = 0; k < 2; k++) { b.min[k] = Math.min(b.min[k], p[k] / S - r); b.max[k] = Math.max(b.max[k], p[k] / S + r) } } return b }

  boot(); root.from = 'design'
  const api = {
    controls, scenes, ground, mount, mass: total, forward, get awake() { return awake }, get scene() { return sceneId },
    // Moves time on by dt seconds. Returns true while anything still moves.
    step(dt) {
      if (!awake || !world) return false
      acc = Math.min(acc + Math.max(0, dt), CAP * H); let n = 0
      while (acc >= H - 1e-9 && awake && n++ < CAP) { tick(); acc = Math.max(0, acc - H) }
      return awake
    },
    pose() { const o = {}, t = awake ? clamp(acc / H, 0, 1) : 1; for (const a of arts) if (!a.prop) for (const u of a.units) for (const { part } of u.b.parts) if (u.cols.has(part.name)) o[part.name] = matrix(worldOf(a, part.name, t)); return o },
    props() { const t = awake ? clamp(acc / H, 0, 1) : 1; return things.map(p => ({ id: p.id, mesh: p.mesh, color: p.color, matrix: matrix(worldOf(p.art, null, t)) })) },
    setControl(id, value) {
      const c = controls.find(q => q.id === id); if (!c) return false; wake()
      if (c.type === 'stick') { const x = +value?.x || 0, y = +value?.y || 0, l = Math.max(1, Math.hypot(x, y)); c.value = { x: x / l, y: y / l }; return true }
      if (c.type === 'toggle') { c.value = !!value; const k = dofs.findIndex(d => d.run === c); if (k >= 0) { act[k].run = nearest(dofs[k], root.phi[k]); if (!c.value) { act[k].to = root.phi[k]; say(dofs[k].ctl, clamp(dofs[k].pct(root.phi[k]), 0, 100)) } } return true }
      c.value = clamp(Number.isFinite(+value) ? +value : 0, c.min, c.max); const k = dofs.findIndex(d => d.ctl === c)
      if (k >= 0 && dofs[k].kind === 'servo') { act[k].to = dofs[k].phi(c.value); if (dofs[k].run?.value) say(dofs[k].run, false) }
      return true
    },
    // The first thing under the ray, without touching it: {part or prop, point, t} or null.
    hit(origin, dir) { const h = cast(origin, dir); return h && { part: h.part || null, prop: h.prop || null, point: h.point, t: h.t } },
    // Takes hold of whatever the ray meets. The hand then moves in the plane that faces the ray.
    grab(origin, dir) {
      release(); const h = cast(origin, dir); if (!h) return null; wake()
      const chain = h.part ? chainOf(h.art, h.part) : [], T = h.part ? worldOf(h.art, h.part) : h.art.T, dof = new Set(chain.map(e => e.dof))
      hand = { art: h.art, part: h.part || null, prop: h.prop || null, chain, dof, turns: chain.at(-1)?.type !== 'slide', local: back(T, mm(h.point)), x: mm(h.point), to: mm(h.point), start: h.point, d: h.d, f: [0, 0, 0], n: 0, pop: 0, max: HAND }
      if (h.art === root) for (const k of dof) { const d = dofs[k]; if (d.wheel) continue; if (d.kind === 'turn') say(d.ctl, 0); else if (d.run?.value) say(d.run, false) }
      return { part: hand.part, prop: hand.prop, point: h.point, t: h.t }
    },
    drag(origin, dir) { if (!hand) return null; const l = len(dir), d = mulS(dir, 1 / l), k = dot(d, hand.d); if (k > .05) hand.to = mm(add(origin, d, dot(sub(hand.start, origin), hand.d) / k)); wake(); return api.held() },
    // For drawing the rubber line: from the held point to the hand, and the pull in newtons.
    held() { return hand && { part: hand.part, prop: hand.prop, from: mulS(at(place(hand.art.T, follow(hand.chain, hand.art.phi, hand.art.dof)), hand.local), 1 / S), to: mulS(hand.to, 1 / S), newtons: +hand.n.toFixed(2), max: hand.max } },
    release,
    // A flick. impulse in N s: 0.02 nudges a small thing, 0.1 is a good knock.
    poke(origin, dir, impulse = .03) { const h = cast(origin, dir); if (!h) return null; wake(); if (!h.art.fixed || h.art.n) { shape(h.art); push(h.art, h.part ? chainOf(h.art, h.part) : [], mm(h.point), () => mulS(h.d, impulse * NEWTON)) } return { part: h.part || null, prop: h.prop || null, point: h.point } },
    setGravity(g) { if (!(g in GRAV)) return false; grav = g; wake(); return true },
    // Tips the table so that things roll towards +X. Coordinates stay with the table; use tiltMatrix to draw it leaning.
    setTilt(deg) { tilt = clamp(+deg || 0, -60, 60); wake() },
    tiltMatrix() { return matrix({ q: qaxis([0, 1, 0], tilt * RAD), p: [0, 0, 0] }) },
    get gravity() { return grav }, get tilt() { return tilt },
    // Lifts the design this far above the table, as it stands now, and lets go. A design on a table or desk comes loose first.
    drop(h = 300) {
      wake(); release(); impact = 0; landing = null
      if (root.fixed) { const u = root.units[0]; root.fixed = false; u.rb.setBodyType(R.RigidBodyType.Dynamic, true); u.rb.setAdditionalMassProperties(u.m, V(u.com), V(u.pr), Q(u.pq), true) }
      if (desk) { const t = things.find(q => q.id === 'desk'); if (t) remove(t.art) }
      const z = (Math.max(1, h) - lowest()) * S
      for (const a of own()) { a.T = { q: a.T.q, p: add(a.T.p, [0, 0, z]) }; a.v = [0, 0, 0]; a.w = [0, 0, 0]; a.rate = a.rate.map(() => 0); for (const u of a.units) { const T = place(a.T, a.n ? follow(u.b.chain, a.phi, a.dof) : ident); u.rb.setTranslation(V(T.p), true); u.rb.setRotation(Q(T.q), true) } a.last = snap(a) }
    },
    spawn(what) {
      const f = spawnables[what]; if (!f) return []; wake(); if (extra.length > 40) extra.splice(0, 6).forEach(id => { const t = things.find(q => q.id === id); if (t) remove(t.art) })
      const b = spot(), c = at(root.T, root.units[0].com), list = f(bounds, [b.max[0] + 25, c[1] / S, 0], [c[0] / S, c[1] / S, Math.max(bounds.max[2], c[2] / S + bounds.max[2] - middle[2]) - ground]); return list.map(p => { p.at = add(p.at, [0, 0, ground]); const id = `${what.replace(/\W+/g, '-')}-${++seq}`; addProp(p, id); extra.push(id); return id })
    },
    setScene(id) { sceneId = id; boot(); root.from = 'design' },
    reset() { boot(); root.from = 'design'; wake(); controls.forEach(c => tell('control', { id: c.id, value: c.value })) },
    readout() {
      const F = root.units[0], v = root.v, up = turnV(root.T.q, [0, 0, 1]), deg = Math.acos(clamp(up[2], -1, 1)) / RAD; let contacts = 0; const push = new Map()
      for (const a of own()) for (const u of a.units) for (const l of u.cols.values()) for (const c of l) world.contactPairsWith(c, o => { let n = 0; world.contactPair(c, o, m => { for (let i = 0; i < m.numContacts(); i++) n += m.contactImpulse(i) }); if (n > 0) { contacts++; if (u.joint && dofs[u.b.rel[0].dof].kind === 'servo') push.set(u, (push.get(u) || 0) + n / H / NEWTON) } })
      const tipped = !root.fixed && deg > 50; if (tipped && !wasTipped) tell('tip', { deg: Math.round(deg) }); wasTipped = tipped
      return { speed: Math.round(Math.hypot(v[0], v[1]) / S), forward: Math.round(dot(v, turnV(root.T.q, forward)) / S), tiltDeg: +deg.toFixed(1), tipped, height: +Math.max(0, lowest()).toFixed(1), contacts, impactG: Math.round(impact), impactIsEstimate: true, grabN: hand ? +hand.n.toFixed(1) : 0, pressN: +Math.max(0, ...push.values()).toFixed(1), rpm: root.rate.map((r, k) => +(r * 30 / Math.PI * (dofs[k].kind === 'turn' ? Math.sign(dofs[k].rate) : 1)).toFixed(1)), awake }
    },
    dispose() { world?.free(); world = null; arts = []; things = []; hand = null; awake = false },
    _: { get root() { return root }, get arts() { return arts }, dofs, plan, get world() { return world } }, // for the tests
  }
  // Where in its cycle a running mechanism would be if it stood like this.
  function nearest(d, f) { let b = 0, m = Infinity; for (let k = 0; k < 240; k++) { const e = Math.abs(d.at(d.period * k / 240) - f); if (e < m - 1e-9) { m = e; b = d.period * k / 240 } } return b }
  return api
}
