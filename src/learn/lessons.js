// Lessons made from the design in front of you. Every generator first checks that its idea really applies, by geometry and
// motion rather than by name alone, and returns null when it doesn't. Numbers come from the current sizes.
import * as M from './measure.js'
import * as F from './formulas.js'
import * as W from './widgets.js'
import { materials } from '../sim/stress-materials.js'
import { meshVolume, gramsOf } from '../kernel/checks.js'
import { layFlat } from '../kernel/print.js'

const f = (v, d = 1) => { const s = v.toFixed(d); return d ? s.replace(/\.?0+$/, '') : s }, low = s => s.charAt(0).toLowerCase() + s.slice(1), PLA = materials.PLA
const bomHas = (c, re) => c.bom.find(b => re.test(b.name)) || null, bomAny = (c, re) => c.bom.find(b => re.test(b.name + ' ' + (b.spec || '')))
const paramLike = (c, re, unit = 'mm') => c.params.find(p => (re.test(p.key) || re.test(p.label)) && (p.unit || '') === unit)
const L = (label, value, unit = '') => ({ label, value, unit })

// Typical running currents, rounded. They are estimates and every lesson that uses them says so.
const DRAW = [[/xiao|esp32|esp8266/i, 'Wi-Fi board', 80], [/raspberry|\bpi (zero|[2345])/i, 'Computer', 400], [/arduino|\bnano\b|\buno\b/i, 'Board', 30], [/motor(?!.*driver)/i, 'Driving', 100], [/servo/i, 'Servo moving', 200], [/sonar|ultrason/i, 'Sonar', 3], [/oled|display/i, 'Screen', 20]]

const make = {
  gears(c) {
    const g = c.gears; if (!g) return null; const a = g.a.teeth, b = g.b.teeth, i = F.gearRatio(a, b), A = g.a.part.name, B = g.b.part.name
    return { title: a === b ? 'Two equal gears' : 'Two gears, two speeds', simple: a === b ? `Both gears have ${a} teeth, so they turn at the same speed in opposite directions.` : `The ${low(A)} has ${a} teeth and the ${low(B)} has ${b}. Each tooth pushes one tooth, so the ${low(B)} turns ${f(i, 2)} times slower.`,
      engineer: { text: `Teeth pass the meeting point at the same rate on both gears, so speed goes down by the ratio of the tooth counts. The module is the tooth size: both gears need the same one to mesh.`, formula: 'i = z₂ / z₁,  a = m (z₁ + z₂) / 2', working: [`i = ${b} / ${a} = ${f(i, 3)}`, `At 60 rpm in: 60 / ${f(i, 3)} = ${f(60 / i, 1)} rpm out`, `Centre distance: ${f(g.module, 2)} × (${a} + ${b}) / 2 = ${f(F.centreDistance(g.module, a, b), 2)} mm`, `Drawn at ${f(g.centre, 2)} mm, which leaves the teeth a little room`] },
      live: [L('Ratio', `${f(i, 2)} to 1`), L('Module', f(g.module, 2), 'mm'), L('Between axles', f(g.centre, 1), 'mm')], show: { parts: [A, B], moving: true, action: 'param', param: c.keyFor(/large|big/i, /teeth/i) }, widget: W.gears({ a, b }),
      quiz: { q: `You add teeth to the ${low(B)}. What happens to its speed?`, options: ['It turns slower', 'It turns faster', 'No change'], answer: 0, why: 'It has more teeth to get past the same meeting point, so one turn takes longer.' } }
  },
  torque(c) {
    const g = c.gears; if (!g || g.a.teeth === g.b.teeth) return null; const i = F.gearRatio(g.a.teeth, g.b.teeth), B = low(g.b.part.name)
    return { title: 'Slower means stronger', simple: `Gears swap speed for turning force. This pair makes the ${B} ${f(i, 1)} times slower and up to ${f(i, 1)} times stronger.`,
      engineer: { text: 'Power is torque times speed. Gears add none, so when speed drops, torque rises by the same factor, less what friction takes. The 90% here is an assumption for dry printed gears, not a measurement.', formula: 'T₂ = T₁ × i × η', working: ['Put in T₁ = 100 N·mm', `No friction: 100 × ${f(i, 3)} = ${f(100 * i, 0)} N·mm`, `With η = 0.9: ${f(100 * i, 0)} × 0.9 = ${f(90 * i, 0)} N·mm`] },
      live: [L('Turning force', `${f(i, 2)} ×`), L('Speed', f(100 / i, 0), '%')], show: { parts: [g.b.part.name], moving: true, action: 'try' }, widget: W.trade({ i }),
      quiz: { q: 'A crane has to lift something heavy with a small motor. Which gear goes on the motor?', options: ['The small one', 'The large one'], answer: 0, why: 'Small driving large gives a slower, stronger output. That is why crane motors spin fast and the hook moves slowly.' } }
  },
  wheel(c) {
    const w = c.wheels[0]; if (!w) return null; const d = Math.round(w.d * 10) / 10, turn = F.wheelTravel(d), mo = c.bom.find(b => /motor/i.test(b.name) && !/driver/i.test(b.name) && /\d+\s*rpm/i.test(b.spec || '')), rpm = mo ? +/(\d+)\s*rpm/i.exec(mo.spec)[1] : 60, V = mo && +(/(\d+(?:\.\d+)?)\s*V\b/.exec(mo.spec)?.[1] || 0), cell = bomHas(c, /li-?po|li-?ion|18650|batter/i), bat = cell && +(/(\d+(?:\.\d+)?)\s*V\b/.exec(cell.spec || '')?.[1] || 0), down = V && bat && bat < V ? bat / V : 1, v = F.wheelSpeed(d, rpm)
    const work = [`One turn: π × ${f(d)} = ${f(turn)} mm`, `v = ${f(turn)} × ${rpm} / 60 = ${f(v, 0)} mm/s`]; if (down < 1) work.push(`That is at ${f(V)} V. On a ${f(bat)} V battery the motor turns at about ${f(bat)} / ${f(V)} of the speed: ${f(v * down, 0)} mm/s, an estimate`)
    return { title: 'How far one turn takes you', simple: `Each time a wheel turns once, it moves ${f(turn / 10)} cm. A bigger wheel goes further per turn, but the motor has to push harder.`,
      engineer: { text: `The edge of a rolling wheel does not slip, so ground speed is the edge length times turns per second. ${mo ? `The motor in the parts list is given as about ${rpm} rpm with no load, so expect less when driving.` : 'The 60 rpm here is only an example.'}`, formula: 'v = π × d × n / 60', working: work }, live: [L('Wheel', f(d), 'mm'), L('Per turn', f(turn, 0), 'mm'), L('Top speed, estimate', f(v * down / 10, 0), 'cm/s')], show: { parts: c.wheels.map(q => q.part.name), moving: true, action: 'param', param: c.keyFor(/wheel|tyre/i, /diam|size|wheel/i) }, widget: W.roll({ d }),
      quiz: { q: 'You double the wheel size and keep the motor. What happens?', options: ['Twice as fast, half the push', 'Twice as fast, same push', 'Same speed'], answer: 0, why: 'Each turn covers twice the ground. The same turning force on a longer radius gives half the push.' } }
  },
  steering(c) {
    const [a] = c.wheels, b = c.wheels.find(w => w !== a && a && Math.abs(w.side - a.side) > 10 && Math.hypot(w.m.at[0] - a.m.at[0], w.m.at[2] - a.m.at[2]) < 0.1 && M.parallel(w.m, a.m)); if (!b || c.wheels.length !== 2) return null; const t = Math.abs(a.side - b.side), d = a.d
    return { title: 'Steering without a steering wheel', simple: 'Run one wheel faster than the other and it curves towards the slower side. Run them in opposite directions and it spins on the spot.',
      engineer: { text: 'Both wheels share one axle line, so they follow circles around the same point. The track is the distance between the middles of the two wheels.', formula: 'R = (b / 2) × (vR + vL) / (vR − vL)', working: [`Track b = ${f(t)} mm`, `Left at 60%, right at 100%: ${f(t / 2)} × 160 / 40 = ${f(F.turnRadius(t, 60, 100))} mm`, `Quarter turn on the spot: each wheel rolls π × ${f(t)} / 4 = ${f(Math.PI * t / 4)} mm, or ${f(Math.PI * t / 4 / (Math.PI * d) * 360, 0)}° of wheel`] },
      live: [L('Track', f(t), 'mm'), L('Circle with one wheel stopped', f(t / 2), 'mm')], show: { parts: [a.part.name, b.part.name], moving: true, action: 'try' }, widget: W.steer({ track: t }),
      quiz: { q: 'The left wheel runs faster than the right one. Which way does it go?', options: ['Right', 'Left', 'Straight on'], answer: 0, why: 'The faster wheel goes round the outside of the curve, so it turns towards the slower one.' } }
  },
  sonar(c) {
    const b = bomAny(c, /ultrason|sonar|sr04|rcwl/i); if (!b) return null; const p = c.parts.find(q => /sonar|ultrason|eye/i.test(q.name)), t = F.echoTime(300)
    return { title: 'Seeing with sound', simple: 'It clicks, too high for you to hear, and times the echo. Sound needs about 3 thousandths of a second to cover one metre, so a quick echo means something is close.',
      engineer: { text: 'The sound travels there and back, so divide by two. Air carries sound a little faster when it is warm, about 0.6 m/s per degree.', formula: 'd = v × t / 2,  v = 331.3 + 0.606 × T', working: ['At 20 °C: v = 331.3 + 0.606 × 20 = 343.4 m/s', `A wall at 300 mm: t = 2 × 0.3 / 343.4 = ${f(t, 2)} ms`, `Treat 0 °C air as 20 °C and you read ${f((F.soundSpeed(20) / F.soundSpeed(0) - 1) * 100, 1)}% too far`] },
      live: [L('Echo from 10 cm', f(F.echoTime(100), 2), 'ms'), L('Echo from 1 m', f(F.echoTime(1000), 2), 'ms')], show: { parts: p ? [p.name] : [] }, widget: W.echo({}),
      quiz: { q: 'The echo takes twice as long. How far is the wall now?', options: ['Twice as far', 'Four times as far', 'Half as far'], answer: 0, why: 'Sound moves at a steady speed, so double the time means double the trip.' } }
  },
  battery(c) {
    const b = c.bom.find(q => /\d+\s*mAh/i.test(q.name + ' ' + (q.spec || ''))); if (!b) return null; const mAh = +/(\d+)\s*mAh/i.exec(b.name + ' ' + (b.spec || ''))[1], loads = []; for (const q of c.bom) { const d = DRAW.find(([re]) => re.test(q.name)); if (d && !/driver/i.test(q.name)) { const n = loads.find(l => l.name === d[1]); if (n) n.mA += d[2] * q.qty; else loads.push({ name: d[1], mA: d[2] * (q.qty || 1) }) } } if (!loads.length || !(mAh > 0)) return null
    const mA = loads.reduce((s, l) => s + l.mA, 0), h = F.batteryHours(mAh, mA), p = c.parts.find(q => /batter|lipo|cell/i.test(q.name)), most = loads.reduce((a, l) => l.mA > a.mA ? l : a)
    return { title: 'How long will it run?', simple: `The battery is a tank. ${mAh} mAh means it can give ${mAh} mA for one hour, and everything you switch on drains it faster.`,
      engineer: { text: 'The currents are typical values we assumed, not measurements of your parts. We count on 80% of the label, because the cut-off comes before the cell is truly empty. Measure yours with a USB or bench meter.', formula: 't = 0.8 × C / I', working: [...loads.map(l => `${l.name}: about ${l.mA} mA`), `Together ${mA} mA`, `t = 0.8 × ${mAh} / ${mA} = ${f(h, 1)} h with everything on`] },
      live: [L('Battery', mAh, 'mAh'), L('Everything on, estimate', f(h, 1), 'h')], show: { parts: p ? [p.name] : [] }, widget: W.battery({ mAh, loads }),
      quiz: loads.length < 2 ? null : { q: 'Which of these uses the most current here?', options: [most.name, ...loads.filter(l => l !== most).slice(0, 2).map(l => l.name)], answer: 0, why: `It takes about ${Math.round(most.mA / mA * 100)}% of the current in this estimate.` } }
  },
  tipping(c, hint) {
    const b = c.balance; if (!b || !(hint || c.wheels.length)) return null; // a tall part may be meant for a wall or a clamp
    const a = F.tipAngle(b.inside, b.height)
    return { title: 'Why it does not fall over', simple: `Everything has a balance point. Tilt this ${f(a, 0)} degrees towards its weakest side and that point passes the edge it stands on, so it falls.`,
      engineer: { text: 'The balance point is worked out from every part: its real shape, and a density we assume for its material. The weakest edge is the side of the footprint closest to it.', formula: 'θ = atan(d / h)', working: [`Weight, estimate: ${f(b.mass, 0)} g`, `Balance point ${f(b.height)} mm above the ground`, `Nearest edge ${f(b.inside)} mm away, measured flat`, `θ = atan(${f(b.inside)} / ${f(b.height)}) = ${f(a, 1)}°`] },
      live: [L('Tips at', f(a, 0), '°'), L('Balance height', f(b.height), 'mm'), L('Weight, estimate', f(b.mass, 0), 'g')], show: { parts: [], action: 'try' }, widget: W.tip({ side: b.side, height: b.height, inside: b.inside }),
      quiz: { q: 'You want it harder to tip. Where should a heavy battery go?', options: ['As low as possible', 'On top', 'It makes no difference'], answer: 0, why: 'Low weight pulls the balance point down, so you have to tilt further before it passes the edge.' } }
  },
  bending(c, hint) {
    const v = k => typeof hint?.[k] === 'number' ? hint[k] : c.values[hint?.[k]], span = v('span'), width = v('width'), thick = v('thick'), part = c.parts.find(p => p.name === hint?.parts?.[0]); if (!part || ![span, width, thick].every(q => q > 0) || span < 2 * thick) return null
    const grams = Math.min(5000, Math.max(20, hint.load || 300)), B = F.bending({ grams, span, width, thick, E: PLA.E }), tp = c.params.find(p => p.key === hint.thick), thicker = thick + 2
    return { title: 'Long arms bend more', simple: `A weight at the end of an arm pulls harder the longer the arm is. Hang it closer in, or make the arm thicker, and it bends far less.`,
      engineer: { text: `We treat the arm as a solid bar fixed at one end, with the weight at its very tip, which is the worst case. Printed ${PLA.label} lying down: E = ${PLA.E} MPa, gives at about ${PLA.yield} MPa. Infill, knocks and heat make a real print weaker.`, formula: 'M = F L,  σ = 6 M / (b t²),  δ = 4 F L³ / (E b t³)', working: [`F = ${f(grams / 1000, 3)} kg × 9.81 = ${f(B.F, 2)} N`, `M = ${f(B.F, 2)} × ${f(span)} = ${f(B.M, 0)} N·mm`, `σ = 6 × ${f(B.M, 0)} / (${f(width)} × ${f(thick)}²) = ${f(B.stress, 2)} MPa`, `δ = 4 × ${f(B.F, 2)} × ${f(span)}³ / (${PLA.E} × ${f(width)} × ${f(thick)}³) = ${B.sag < 0.1 ? f(B.sag, 3) : f(B.sag, 2)} mm`, `${f(thicker)} mm thick instead: bends ${f((thicker / thick) ** 3, 2)} times less`] },
      live: [L('Bending at the root', f(B.M, 0), 'N·mm'), L('Stress', f(B.stress, 2), 'MPa'), L(`Sag with ${grams} g`, B.sag < 0.1 ? f(B.sag, 3) : f(B.sag, 2), 'mm')], show: { parts: [part.name], action: 'stress', ...(tp && { param: tp.key }) }, widget: W.bend({ span, width, thick, grams, E: PLA.E, tMin: tp?.min ?? thick / 2, tMax: tp?.max ?? thick * 1.5 }),
      quiz: { q: 'You make the arm twice as long with the same weight on the end. How much more does it sag?', options: ['8 times', '2 times', '4 times'], answer: 0, why: 'Sag grows with the length cubed: 2 × 2 × 2 = 8.' } }
  },
  stiffness(c) {
    const p = paramLike(c, /\bwall/i); if (!p) return null; const t = c.values[p.key], a = p.min, k = (t / a) ** 3, D = PLA.E * t ** 3 / 12 / (1 - PLA.nu ** 2), part = c.parts.filter(q => q.kind !== 'bought').sort((x, y) => y.box.size[0] * y.box.size[1] * y.box.size[2] - x.box.size[0] * x.box.size[1] * x.box.size[2])[0], I0 = 20 * t ** 3 / 12, I1 = F.ribbed(20, t, t, 3 * t)
    return { title: 'A little thicker, a lot stiffer', simple: `Make a wall twice as thick and it bends 8 times less. Your ${f(t)} mm wall ${k > 1.01 ? `is ${f(k, 1)} times as stiff as a ${f(a)} mm one` : `is the thinnest this design allows`}.`,
      engineer: { text: 'Bending stretches one face and squeezes the other. The further apart the faces, the more they resist, and that grows with the cube. A rib uses the same trick: it puts plastic far from the middle.', formula: 'D = E t³ / (12 (1 − ν²))', working: [`D = ${PLA.E} × ${f(t)}³ / (12 × (1 − ${PLA.nu}²)) = ${f(D, 0)} N·mm`, `Against ${f(a)} mm: (${f(t)} / ${f(a)})³ = ${f(k, 2)} times as stiff`, `Plastic: ${f(t)} / ${f(a)} = ${f(t / a, 2)} times as much`, `A rib ${f(t)} wide and ${f(3 * t)} tall on every 20 mm: ${f(I1 / I0, 0)} times as stiff for ${f(3 * t * t / (20 * t) * 100, 0)}% more plastic`] },
      live: [L('Wall', f(t), 'mm'), L(`Stiffness against ${f(a)} mm`, `${f(k, 1)} ×`), L('Plastic', `${f(t / a, 1)} ×`)], show: { parts: part ? [part.name] : [], action: 'param', param: p.key }, widget: W.cube({ now: t, min: p.min, max: p.max }),
      quiz: { q: 'A wall goes from 1 mm to 3 mm. How much stiffer is it?', options: ['27 times', '3 times', '9 times'], answer: 0, why: '3 × 3 × 3 = 27. It only uses 3 times the plastic.' } }
  },
  geneva(c) {
    const g = c.stepper; if (!g) return null; const n = g.steps, q = F.geneva(n, g.centre)
    return { title: 'Moving in steps', simple: `One full turn of the crank moves the wheel exactly one step of ${f(q.step)} degrees. The rest of the time it is locked in place.`,
      engineer: { text: 'This is a Geneva drive. The pin enters each slot straight on, so the wheel starts and stops gently instead of being hit. That fixes the pin radius from the number of slots and the distance between the axles.', formula: 'share = 1/2 − 1/n,  a = C × sin(180° / n)', working: [`Step: 360 / ${n} = ${f(q.step)}°`, `Moving for 180 − 360 / ${n} = ${f(q.moving)}° of each crank turn, ${f(q.share * 100, 1)}% of the time`, `Pin radius: ${f(g.centre)} × sin(${f(180 / n)}°) = ${f(q.pin)} mm`, `${n} crank turns for one wheel turn`] },
      live: [L('Steps', n), L('Each step', f(q.step), '°'), L('Share of time moving', f(q.share * 100, 0), '%')], show: { parts: [...g.driver.parts.slice(0, 2), g.wheel.parts[0]], moving: true, action: 'param', param: c.keyFor(/step/i, /step/i) }, widget: W.indexer({ n }),
      quiz: { q: 'You give the wheel more steps. How long does it rest on each turn of the crank?', options: ['A smaller share', 'A larger share', 'The same'], answer: 0, why: `The pin is in a slot for 180 − 360 / n degrees. More slots, longer in the slot, shorter rest.` } }
  },
  crank(c) {
    const h = c.crank; if (!h) return null; const push = 5, T = push * h.r, pin = c.stepper ? F.geneva(c.stepper.steps, c.stepper.centre).pin : 0, far = h.r * 1.5
    return { title: 'A longer handle is easier', simple: `Pushing further from the axle turns harder. This grip sits ${f(h.r)} mm out, so a light push is enough.`,
      engineer: { text: `Torque is force times distance from the axle, when you push at a right angle. The ${push} N push is an example, about the weight of half a litre of water.`, formula: 'T = F × r', working: [`T = ${push} N × ${f(h.r)} mm = ${f(T, 0)} N·mm`, ...(pin ? [`At the pin, ${f(pin)} mm out: ${f(T, 0)} / ${f(pin)} = ${f(T / pin, 1)} N`] : []), `Handle half as long again, ${f(far)} mm: ${f(push * h.r / far, 1)} N gives the same torque`] },
      live: [L('Grip from axle', f(h.r), 'mm'), L(`Torque from ${push} N`, f(T, 0), 'N·mm')], show: { parts: [h.part.name], moving: true, action: 'try' }, widget: W.lever({ r: h.r, need: T }),
      quiz: { q: 'Why is a door handle far from the hinges?', options: ['It needs less push there', 'It looks better', 'It makes the door lighter'], answer: 0, why: 'More distance from the hinge, more turning from the same push.' } }
  },
  screw(c) {
    const s = c.screw, m = s && bomAny(c, /\bM(\d+)/); if (!s || !m) return null; const d = +/\bM(\d+)/.exec(m.name + ' ' + (m.spec || ''))[1]; if (Math.abs(s.pitch / ({ 3: 0.5, 4: 0.7, 5: 0.8, 6: 1, 8: 1.25, 10: 1.5, 12: 1.75 }[d] || -1) - 1) > 0.02) return null
    const T = 200, q = F.screwForce({ torque: T, d, pitch: s.pitch }), lead = F.leadAngle(d, s.pitch)
    return { title: 'A screw is a ramp wrapped round a rod', simple: `One full turn moves the ${low(s.riding || 'end')} only ${f(s.pitch, 2)} mm. A long, easy turn becomes a short, strong squeeze.`,
      engineer: { text: `Most of your effort goes into friction in the thread. That sounds bad, but it is why the clamp stays shut when you let go: the ramp is much too shallow to slide back. The nut factor K = 0.2 is the usual value for dry steel, so read the force as an estimate.`, formula: 'F = T / (K × d)', working: [`A light twist: T = 0.2 N·m = ${T} N·mm`, `F = ${T} / (0.2 × ${d}) = ${f(q.real, 0)} N, about ${f(q.real / F.G, 0)} kg of squeeze`, `With no friction it would be 2π × ${T} / ${f(s.pitch, 2)} = ${f(q.ideal, 0)} N`, `Slope of the thread: ${f(lead, 1)}°. Steel on steel only slides back above about 8°`] },
      live: [L('Per turn', f(s.pitch, 2), 'mm'), L('Turns to close here', f(s.travel / s.pitch, 1)), L('Squeeze, estimate', f(q.real, 0), 'N')], show: { parts: s.parts, moving: true, action: 'try' }, widget: W.screw({ pitch: s.pitch, travel: s.travel }),
      quiz: { q: 'A finer thread moves less per turn. What does that do to the squeeze?', options: ['It gets a bit stronger', 'It gets weaker', 'Nothing'], answer: 0, why: 'The same turn is spread over a shorter move. Friction eats part of the gain, so it is a bit, not a lot.' } }
  },
  layers(c, hint) {
    const part = c.parts.find(p => p.name === hint?.parts?.[0]) || (c.has('bending') && c.parts.find(p => p.name === c.has('bending').parts?.[0])); if (!part || part.kind === 'bought') return null; const flat = /^[+-]?[XY]$/.test(part.flip || '') && part.flip !== 'X', r = PLA.across / PLA.yield
    return { title: 'Prints are strong along the layers', simple: `A print is a stack of thin sheets. It is tough along the sheets and splits between them, so ${flat ? `the ${low(part.name)} is printed on its side` : 'think about which way it is pulled before you print'}.`,
      engineer: { text: 'Figures from a maker data sheet for printed PLA bars, pulled flat and upright. Your printer, colour and temperature will change them.', formula: 'share = σ between layers / σ along layers', working: [`Along the layers: ${PLA.yield} MPa`, `Between the layers: ${PLA.across} MPa`, `${PLA.across} / ${PLA.yield} = ${f(r, 2)}, so upright you keep about ${f(r * 100, 0)}%`] },
      live: [L('Lying down', PLA.yield, 'MPa'), L('Standing up', PLA.across, 'MPa')], show: { parts: [part.name], action: 'stress' }, widget: W.layers({ along: PLA.yield, across: PLA.across }),
      quiz: { q: 'You print a coat hook standing up, so its layers lie flat across the arm. What happens under load?', options: ['It can split at a layer', 'It gets stronger', 'Nothing changes'], answer: 0, why: 'The load pulls the layers apart, which is the weakest direction.' } }
  },
  clearance(c, hint) {
    let g = c.gap, names = g && [g.inner.name, g.outer.name], len = g?.length, gap = g?.gap; if (!g && hint?.parts?.length === 2) { const [a, b] = hint.parts.map(n => c.parts.find(p => p.name === n)); const n = a && b && M.nestGap(a, b); if (n) { gap = n.gap; len = n.length; names = [a.name, b.name] } } if (!(gap > 0)) return null
    gap = Math.round(gap * 100) / 100; const fit = W.fitName(gap), p = paramLike(c, /clearance|\bplay\b|\bgap per/i), turn = !!g, w = !turn || len > 0.4 * g.shaft ? F.wobble(gap, len) : null
    return { title: 'Leave room to move', simple: `Two parts drawn the same size will not go together. Here there is ${f(gap, 2)} mm of air on each side between the ${low(names[0])} and the ${low(names[1])}: ${low(fit[1])}.`,
      engineer: { text: `Home printers are usually within 0.1 to 0.2 mm, and holes tend to come out small. So plan the gap: about 0.05 to 0.1 per side to press, 0.2 to slide, 0.3 to spin.`, formula: turn ? 'c = (D − d) / 2,  θ = atan(2 c / L)' : 'c = gap per side,  θ = atan(2 c / L)', working: [turn ? `c = (${f(g.hole, 2)} − ${f(g.shaft, 2)}) / 2 = ${f(gap, 2)} mm, measured on the model` : `c = ${f(gap, 2)} mm, measured on the model`, ...(w ? [`Overlap L = ${f(len, 1)} mm`, `Most it can lean: atan(2 × ${f(gap, 2)} / ${f(len, 1)}) = ${f(w, 1)}°`] : [])] },
      live: [L('Gap per side', f(gap, 2), 'mm'), L('Fit', fit[1]), ...(w ? [L('Can lean', f(w, 1), '°')] : [])], show: { parts: names, ...(p && { action: 'param', param: p.key }) }, widget: W.fits({ gap: Math.min(gap, 0.6), length: len }),
      quiz: { q: 'A printed pin will not go into its hole. What should you change?', options: ['A little more gap', 'Hit it with a hammer', 'Print it hotter'], answer: 0, why: 'Add 0.1 mm per side and print a small test piece first.' } }
  },
  bus(c) {
    const t = c.wiring.flat().join(' '); if (!/\bSDA\b/i.test(t) || !/\bSCL\b/i.test(t)) return null; const bme = bomHas(c, /bme ?280/i), p = c.parts.find(q => /sensor|display|oled/i.test(q.name)), n = bme ? 11 : 3, ms = F.i2cTime(n)
    return { title: 'A whole conversation on two wires', simple: 'One wire ticks like a clock. The other carries a 1 or a 0 on each tick. Eight ticks make a number, and every part on the wires has its own address.',
      engineer: { text: bme ? 'This bus is called I²C. Reading the BME280 takes three bytes to ask and eight to answer: pressure, temperature and humidity. Its address is 0x76 or 0x77, set by one pin, so two can share the wires.' : 'This bus is called I²C. Each byte is 8 bits plus one bit that says "got it". Addresses have 7 bits, and 112 of the 128 are free to use.', formula: 't = 9 × bytes / clock', working: ['Standard clock: 100 000 ticks per second', `${n} bytes × 9 = ${n * 9} ticks`, `t = ${n * 9} / 100 000 = ${f(ms, 2)} ms`] },
      live: [L('Data wires', 2), L(bme ? 'One full reading' : 'Reading one byte', f(ms, 2), 'ms')], show: { parts: p ? [p.name] : [] }, widget: W.bus(),
      quiz: { q: 'You add a second sensor with a different address. How many more data wires?', options: ['None', 'Two', 'Four'], answer: 0, why: 'They share the same two wires. The address says who should answer. Each still needs power and ground.' } }
  },
  servo(c) {
    const b = bomHas(c, /servo/i), m = c.motion.find(q => q.type === 'swing' && q.parts.some(n => /servo|horn/i.test(n))); if (!b || !m || !bomAny(c, /arduino|esp32|pico|xiao/i)) return null; const sweep = c.grip?.sweep ?? 2 * Math.abs(m.amount || 0); if (!(sweep > 0 && sweep <= 180)) return null; const a = 90 - sweep / 2, z = 90 + sweep / 2
    return { title: 'How a servo knows where to stop', simple: `A servo listens for a short pulse 50 times a second. The length of the pulse is the angle, and this design uses ${f(sweep, 0)} degrees of its swing.`,
      engineer: { text: "Inside, a sensor on the shaft tells a small circuit how far off it is, and the motor runs until the two agree. The numbers are the defaults of Arduino's Servo library. Real servos differ a little, so find your end stops slowly.", formula: 'pulse = 544 + angle × (2400 − 544) / 180', working: [`Middle, 90°: ${f(F.servoPulse(90), 0)} µs`, `One end, ${f(a, 0)}°: 544 + ${f(a, 0)} × 10.31 = ${f(F.servoPulse(a), 0)} µs`, `Other end, ${f(z, 0)}°: 544 + ${f(z, 0)} × 10.31 = ${f(F.servoPulse(z), 0)} µs`] },
      live: [L('Swing used', f(sweep, 0), '°'), L('Pulses', `${f(F.servoPulse(a), 0)} to ${f(F.servoPulse(z), 0)}`, 'µs')], show: { parts: m.parts.slice(0, 3), moving: true }, widget: W.pulse({ sweep }),
      quiz: { q: 'You send a longer pulse. What does the servo do?', options: ['Turns to a new angle and holds', 'Spins faster', 'Turns for longer, then lets go'], answer: 0, why: 'The pulse sets a place to be, not a speed. It keeps holding that place.' } }
  },
  grip(c) {
    const g = c.grip, b = bomHas(c, /sg90|mg90/i); if (!g || !b) return null; const T = 1.8 * F.G * 10, s0 = g.samples[0], s1 = g.samples.at(-1), F0 = T / s0.arm, F1 = T / s1.arm
    return { title: 'From servo twist to finger squeeze', simple: `The servo twists, the arms turn that into a squeeze. Each finger can press with up to ${f(F0, 1)} N, about the weight of ${f(F0 / F.G * 1000, 0)} g, and less in everyday use.`,
      engineer: { text: 'Work in equals work out: a small turn of the servo closes the gap by so many mm. We read that off the motion of this model. 1.8 kg·cm at 4.8 V is the data sheet figure for the moment the servo stalls. Stay under half of it, or it gets hot.', formula: 'F = T / (dx / dθ)', working: [`T = 1.8 kg·cm = 1.8 × 9.81 × 10 = ${f(T, 0)} N·mm`, `Nearly closed the gap changes ${f(s0.arm)} mm per radian: ${f(T, 0)} / ${f(s0.arm)} = ${f(F0, 2)} N`, `Wide open: ${f(T, 0)} / ${f(s1.arm)} = ${f(F1, 2)} N`, `Half of stall, nearly closed: ${f(F0 / 2, 1)} N. Friction takes more`] },
      live: [L('Nearly closed, at most', f(F0, 1), 'N'), L('Wide open, at most', f(F1, 1), 'N')], show: { parts: g.jaws.map(j => j.name), moving: true, action: 'try' }, widget: W.squeeze({ samples: g.samples, torque: T, range: g.range }),
      quiz: { q: 'You make the arms longer for a wider opening. What happens to the grip?', options: ['It gets weaker', 'It gets stronger', 'It stays the same'], answer: 0, why: 'The same twist moves the fingers further, so it can push less hard.' } }
  },
  parallel(c) {
    const p = c.parallel; if (!p) return null
    return { title: 'Fingers that stay straight', simple: `The ${low(p.part.name)} rides on two arms of the same length. That makes a parallelogram, so it slides sideways without ever tilting.`,
      engineer: { text: 'Opposite sides of a parallelogram stay parallel at every angle. The finger still travels along an arc, so it also moves forward or back a little as it closes.', formula: 'x = L sin θ,  y = L cos θ', working: [`Arm length L = ${f(p.link)} mm, arms ${f(p.base)} mm apart, measured on the motion`, `The arms swing ${f(p.swing)}° each way`, `If one arm were 20% shorter, straight up the finger would tilt ${f(Math.abs(F.couplerTilt(p.base, p.link, p.link * 0.8, 0) ?? 0))}°`] },
      live: [L('Arm length', f(p.link), 'mm'), L('Finger tilt', '0', '°')], show: { parts: [p.part.name, ...p.arms.map(a => a.parts[0])], moving: true }, widget: W.fourBar({ link: p.link, base: p.base, swing: p.swing }),
      quiz: { q: 'Where else is this used?', options: ['Desk lamps that keep their angle', 'Door hinges', 'Bicycle wheels'], answer: 0, why: 'A lamp with two parallel arms keeps the shade level while you move it.' } }
  },
  print(c) {
    const P = c.parts.filter(p => p.kind !== 'bought'); if (!P.length) return null; const area = p => { let s = 0; for (let t = 0; t < p.i.length; t += 3) { const [a, b, d] = [p.i[t] * 3, p.i[t + 1] * 3, p.i[t + 2] * 3], u = [0, 1, 2].map(k => p.v[b + k] - p.v[a + k]), w = [0, 1, 2].map(k => p.v[d + k] - p.v[a + k]); s += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2 } return s }
    const grams = c.checks?.filament?.grams > 0 ? c.checks.filament.grams : P.reduce((s, p) => s + gramsOf(Math.abs(meshVolume(p)), area(p)), 0), tall = P.map(p => [p, layFlat(p).size[2]]).sort((a, b) => b[1] - a[1])[0], t = F.printTime(grams, 0.2), say = h => h < 1 ? `${Math.round(h * 60)} min` : `${f(h, 1)} h`
    return { title: 'Built one layer at a time', simple: `The printer draws thin slices on top of each other. At 0.2 mm each, the ${low(tall[0].name)} takes ${Math.ceil(tall[1] / 0.2 - 1e-6)} slices.`,
      engineer: { text: 'A rough estimate for PLA with 25% infill, a 0.45 mm wide line at 50 mm/s, and a quarter extra for moving about. Fast printers do better. Your slicer knows the real number.', formula: 't = 1.25 × m / ρ / (w × h × v)', working: [`Filament: about ${f(grams, 1)} g, or ${f(grams / 1.24, 1)} cm³`, `Flow: 0.45 × 0.2 × 50 = 4.5 mm³ per second`, `t = 1.25 × ${f(grams / 1.24 * 1000, 0)} / 4.5 / 3600 = ${say(t)}`, `Layers: ${f(tall[1])} / 0.2 = ${Math.ceil(tall[1] / 0.2 - 1e-6)}`] },
      live: [L('Print time, estimate', say(t)), L('Filament, estimate', f(grams, 0), 'g')], show: { parts: P.map(p => p.name) }, widget: W.slices({ height: tall[1], grams }),
      quiz: { q: 'You go from 0.2 mm layers to 0.1 mm. What happens to the print time?', options: ['It about doubles', 'It halves', 'It stays the same'], answer: 0, why: 'Twice as many layers, and each one still has to be drawn.' } }
  },
}
/** Every topic a design may name in its optional `learn` list, in the order used when it names none. */
export const TOPICS = ['gears', 'torque', 'geneva', 'grip', 'parallel', 'wheel', 'steering', 'sonar', 'screw', 'bending', 'crank', 'clearance', 'tipping', 'battery', 'servo', 'bus', 'stiffness', 'layers', 'print']

// The right answer is written first above; this spreads it around, the same way every time
const mix = q => { if (!q) return null; const n = q.options.length, k = [...q.q].reduce((s, c) => s + c.charCodeAt(0), 0) % n, order = q.options.map((_, i) => (i + k) % n); return { ...q, options: order.map(i => q.options[i]), answer: order.indexOf(q.answer) } }

const lazy = (o, k, fn) => Object.defineProperty(o, k, { configurable: true, get() { let v = null; try { v = fn() } catch { /* an odd shape teaches nothing */ } Object.defineProperty(o, k, { value: v }); return v } })
/**
 * lessons({design, built:{parts, motion}, values?, checks?, max = 5}) -> [{id, title, simple, engineer:{text, formula, working}, live, show, widget, quiz}]
 * design.learn (optional) picks and orders topics: ['gears', {topic:'bending', parts:['Frame'], span:'reach', thick:'thick', width:'width', load:300}].
 * A named topic still has to pass its own check, so a wrong hint adds nothing.
 */
export function lessons({ design, built, values, checks, max = 5 }) {
  if (!built?.parts?.length) return []
  const params = design.params || [], hints = (Array.isArray(design.learn) ? design.learn : []).map(q => typeof q === 'string' ? { topic: q } : q).filter(q => q && make[q.topic]), parts = built.parts, motion = built.motion || []
  const c = { design, parts, motion, params, bom: (design.bom || []).map(b => ({ ...b, name: String(b.name || ''), spec: String(b.spec || '') })), wiring: design.wiring || [], checks, values: values || Object.fromEntries(params.map(p => [p.key, p.value])), has: t => hints.find(q => q.topic === t),
    keyFor: (a, b) => (params.find(p => a.test(p.label) && b.test(p.label)) || params.find(p => a.test(p.label) || a.test(p.key)))?.key }
  lazy(c, 'gears', () => M.gearPair(parts, motion)); lazy(c, 'wheels', () => M.wheels(parts, motion)); lazy(c, 'balance', () => M.balance(parts)); lazy(c, 'gap', () => M.runningGap(parts, motion)); lazy(c, 'stepper', () => M.stepper(motion)); lazy(c, 'screw', () => M.screwOf(motion)); lazy(c, 'grip', () => M.grip(parts, motion)); lazy(c, 'parallel', () => M.parallelogram(parts, motion)); lazy(c, 'crank', () => M.crankOf(parts, motion))
  const out = [], done = new Set(), sound = l => ![l.title, l.simple, l.engineer.text, ...l.engineer.working, ...l.live.map(q => q.value)].some(s => /NaN|undefined|Infinity|null/.test(String(s)))
  const teach = (topic, hint) => { if (done.has(topic) || out.length >= max) return; done.add(topic); let l = null; try { l = make[topic](c, hint) } catch { /* skip it */ } if (l && sound(l)) { const s = l.show; if (s.action === 'param' && !s.param) delete s.action; if (!s.param) delete s.param; out.push({ id: topic, ...l, quiz: mix(l.quiz) || undefined }) } }
  for (const h of hints) teach(h.topic, h); if (out.length < 3) for (const t of TOPICS) teach(t)
  return out
}
