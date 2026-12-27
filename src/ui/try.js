// "Try it": push, drive and drop the design in live physics, or load a part and watch where it strains.
import { $, range, seg } from './dom.js'
export function createTry(app) {
  const { stage, face, h, icon, toast } = app
  let kind = 'move', phys = null, loadingP = null, stress = null, S = null, tool = 'grab', slow = false, gravity = 'earth', tilt = 0, live = null, token = 0, tick = 0, keys = {}, bits = []
  let part = null, mat = { id: 'PLA', infill: 20, walls: 3 }, hold = [], push = null, newtons = 10, dir = [0, 0, -1], unit = null, shown = null, work = 0, exaggerate = null, aiming = null, drops = 300, scaleBy = null
  const printed = () => app.built.parts.filter(p => p.kind !== 'bought')
  const EV = { tip: () => { face.feel('startled', 2.5) }, land: e => { face.feel(e.g > 200 ? 'startled' : 'unsure', 2); toast(`Landed at ${(e.speed / 1000).toFixed(1)} m/s, roughly ${e.g} g.`) }, off: e => { face.feel('startled', 2); toast(`${e.part} popped off.`) }, control: e => bits.find(b => b.id === e.id)?.set(e.value) }

  // ---------- moving ----------
  async function startPhysics() {
    const my = ++token; stage.physics(null)
    try {
      loadingP ??= import('../sim/physics.js'); const { createPhysics } = await loadingP
      const p = await createPhysics({ parts: app.built.parts, motion: app.built.motion, sim: app.built.sim || app.D.sim, onEvent: e => EV[e.type]?.(e) })
      if (my !== token) return p.dispose(); phys?.dispose(); phys = p; phys.setGravity(gravity); if (tilt) phys.setTilt(tilt); stage.st.slow = slow ? .2 : 1; stage.physics(phys); app.render(); app.dock(); hudMove()
    } catch (e) { if (my === token) { toast('The simulator could not start on this device.'); console.error(e) } }
  }
  function stick(c) {
    const el = h('div', { class: 'stick', 'data-glass': 'clear', role: 'application', tabIndex: 0, 'aria-label': `${c.label}. Drag, or use the arrow keys.` }, h('b')); let id = null
    const put = (x, y) => { const l = Math.max(1, Math.hypot(x, y)); x /= l; y /= l; el.style.setProperty('--x', x * 34 + 'px'); el.style.setProperty('--y', -y * 34 + 'px'); phys?.setControl(c.id, { x, y }); stage.wake() }
    const at = e => { const b = el.getBoundingClientRect(); put((e.clientX - b.left - b.width / 2) / 42, -(e.clientY - b.top - b.height / 2) / 42) }
    el.onpointerdown = e => { id = e.pointerId; el.setPointerCapture(id); el.classList.add('held'); at(e); face.feel('delighted', 3) }; el.onpointermove = e => { if (e.pointerId === id) at(e) }; el.onpointerup = el.onpointercancel = () => { id = null; el.classList.remove('held'); put(0, 0) }
    el.drive = put; return el
  }
  function hudMove() {
    if (!phys || kind !== 'move') return app.hud(); const c = phys.controls.find(c => c.type === 'stick'); const el = c && stick(c); api.stick = el
    live = h('div', { class: 'live', 'data-glass': 'clear' }); app.hud(el, live); readout()
  }
  function readout() {
    if (!live || !phys) return; const r = phys.readout(), items = [], held = phys.held()
    if (phys.controls.some(c => c.type === 'stick')) items.push(['Speed', `${(Math.abs(r.speed) / 10).toFixed(0)} cm/s`]); else if (r.rpm?.length) items.push(['Turning', `${Math.abs(r.rpm[0]).toFixed(0)} rpm`])
    items.push(['Lean', `${r.tiltDeg.toFixed(0)}°`]); if (held) items.push(['Pull', `${held.newtons.toFixed(1)} N`]); else if (r.pressN) items.push(['Squeeze', `${r.pressN.toFixed(1)} N`]); else if (r.impactG > 5) items.push(['Last bump', `~${r.impactG} g`])
    const key = items.map(i => i[0]).join(); if (live.key !== key) { live.key = key; live.replaceChildren(...items.map(([a]) => h('span', {}, a, h('strong', {})))) } items.forEach(([, v], i) => { live.children[i].lastChild.textContent = v })
  }
  addEventListener('keydown', e => key(e, 1)); addEventListener('keyup', e => key(e, 0))
  function key(e, on) { const k = { w: 'u', a: 'l', s: 'd', d: 'r' }[e.key.toLowerCase()]; if (!k || !api.stick?.isConnected || /INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return; if (e.repeat) return; keys[k] = on; api.stick.drive((keys.r || 0) - (keys.l || 0), (keys.u || 0) - (keys.d || 0)) }
  function movePanel() {
    if (!phys) return [h('h2', {}, 'Setting up the table'), h('p', {}, 'Working out weights, joints and motors.')]
    bits = []; const c = phys.controls.filter(c => c.type !== 'stick')
    const ctl = c.map(c => {
      if (c.type === 'toggle') { const b = h('button', { class: 'go', onclick: () => { c.value = !c.value; phys.setControl(c.id, c.value); b.lastChild.textContent = c.value ? 'Stop' : c.label; stage.wake() } }, icon('play'), h('span', {}, c.value ? 'Stop' : c.label)); return b }
      const v = h('span', { class: 'v' }), show = x => { v.textContent = `${Math.round(x)} ${c.unit || ''}` }, r = range({ min: c.min, max: c.max, value: c.value, label: c.label, on: x => { show(x); phys.setControl(c.id, x); stage.wake() } }); show(c.value); bits.push({ id: c.id, set: x => { r.set(x); show(x) } })
      return h('div', { class: 'par' }, h('span', { class: 'lb' }, c.label), v, r)
    })
    const tv = h('span', { class: 'v' }, `${tilt}°`)
    return [h('p', {}, phys.controls.some(c => c.type === 'stick') ? 'Drive it with the stick or the W A S D keys. Grab any part and pull.' : 'Grab any part and pull. The moving parts really move.'), ...ctl, h('h3', {}, 'Add things'), h('div', { class: 'two' }, ...[['ramp', 'Ramp'], ['crate stack', 'Crates'], ['ball', 'Ball'], ['block', 'Block']].map(([k, t]) => h('button', { class: 'go', onclick: () => { phys.spawn(k); stage.wake() } }, t))),
      h('h3', {}, 'Gravity'), seg(h('div', { class: 'seg sm' }), [['earth', 'Earth'], ['moon', 'Moon'], ['none', 'None']], gravity, v => { gravity = v; phys.setGravity(v); stage.wake() }),
      h('div', { class: 'par' }, h('span', { class: 'lb' }, 'Tilt the table'), tv, range({ min: -40, max: 40, value: tilt, label: 'Tilt the table', on: v => { tilt = Math.abs(v) < 1.5 ? 0 : Math.round(v); tv.textContent = `${tilt}°`; phys.setTilt(tilt); stage.wake() } })),
      h('p', { class: 'foot' }, `Weighs about ${Math.round(phys.mass)} g in this simulation. It uses real shapes, friction and motor limits, but your print will differ a little.`)]
  }

  // ---------- strength ----------
  async function startStress() {
    const my = ++token; stage.physics(null); phys?.dispose(); phys = null; app.hud(); live = null
    if (!S) { const m = await import('../sim/stress.js'); S = m.createStress(); S.mod = m } if (my !== token) return
    part = app.built.parts.find(p => p.name === part?.name && p.kind !== 'bought') || [...printed()].sort((a, b) => b.volume - a.volume)[0]; if (!part) { toast('Nothing here is printed, so there is nothing to test.'); return }
    pick(part)
  }
  function pick(p) {
    clear(); part = p; stage.look(app.built.parts.length > 1 ? [p.name] : null); S.load(p); const s = S.suggest(p); hold = s.fixed; push = s.loads[0]; const f = push.force, n = Math.hypot(...f); newtons = Math.max(1, Math.round(n)); dir = f.map(v => v / n); aiming = null; api.why = s.how || s.title || s.note; run()
  }
  function clear() { if (shown) stage.field(shown, null); shown = null; stage.marks([]); unit = null; exaggerate = null }
  async function run() {
    const my = ++work; unit = null; api.result = null; api.progress = 0; app.render(); marks()
    try {
      const r = await S.solve({ fixed: hold, loads: [{ ...push, force: dir.map(v => v * newtons) }], material: mat, onProgress: e => { if (my !== work) return; api.progress = e.progress; if (e.result) show(e.result, true) } })
      if (my !== work) return; unit = { r, n: newtons }; show(r); face.feel({ ok: 'delighted', warn: 'unsure', bad: 'startled' }[r.verdict.level], 3)
    } catch (e) { if (my !== work || e.name === 'Stopped') return; api.result = null; api.error = e.message; app.render() }
  }
  function show(r, quick) {
    api.result = r; api.error = null; api.quick = quick; const n = r.stress.length, c = new Float32Array(n * 3), full = scaleOf(r) === 'limit', max = full ? S.legend(r).max : r.maxStress || 1
    for (let i = 0; i < n; i++) { const q = S.colorRamp(r.stress[i] / max); c[i * 3] = q[0]; c[i * 3 + 1] = q[1]; c[i * 3 + 2] = q[2] }
    const size = Math.max(...part.box.size); exaggerate = r.maxDisplacement > 0 ? Math.min(Math.max(1, size * .07 / r.maxDisplacement), 5000) : 1
    shown = part.name; stage.field(part.name, { displacement: r.displacement, colors: c }, exaggerate); marks(); app.render()
  }
  // Far from its limit a part would look plain white, so by default show the pattern instead and say so.
  const scaleOf = r => scaleBy || (r.safety > 3 ? 'pattern' : 'limit')
  function marks() {
    if (!part || kind !== 'stress') return; const mid = f => f.centre || f.point || f.face?.centre, L = Math.max(...part.box.size), m = hold.map(f => ({ kind: 'hold', at: mid(f) })).filter(m => m.at), p = mid(push)
    if (p) m.push({ kind: 'force', at: p.map((v, i) => v - dir[i] * L * .42), to: p, text: `${newtons} N` }); stage.marks(m)
  }
  let fr = 0
  function setForce(n) { newtons = n; marks(); if (unit) { cancelAnimationFrame(fr); fr = requestAnimationFrame(() => show(S.scale(unit.r, newtons / unit.n))) } }
  const DIRS = [['down', 'Down', [0, 0, -1]], ['up', 'Up', [0, 0, 1]], ['left', 'Left', [0, -1, 0]], ['right', 'Right', [0, 1, 0]], ['front', 'Back', [-1, 0, 0]], ['back', 'Forward', [1, 0, 0]]]
  const kg = n => n / 9.81 >= 1 ? `${(n / 9.81).toFixed(1)} kg` : `${Math.round(n / 9.81 * 1000)} g`
  function stressPanel() {
    if (!part || !S) return [h('h2', {}, 'Getting ready'), h('p', {}, 'Loading the strength test.')]
    const r = api.result, out = [], list = printed(), v = h('span', { class: 'v' }, `${newtons} N, like ${kg(newtons)}`)
    if (r) { const lg = S.legend(r), s = r.safety; out.push(h('div', { class: 'verdict ' + r.verdict.level, 'aria-live': 'polite' }, h('strong', {}, api.quick ? 'Rough first look' : r.verdict.title), h('p', {}, api.quick ? 'Solving again with finer detail. These numbers will change.' : r.verdict.detail)), h('div', { class: 'facts' }, h('div', {}, h('strong', {}, s > 20 ? '20+' : s.toFixed(1) + '×'), 'safety margin'), h('div', {}, h('strong', {}, r.maxDisplacement < .01 ? '<0.01' : r.maxDisplacement.toFixed(2)), 'mm of bend'), h('div', {}, h('strong', {}, r.maxStress.toFixed(1)), 'MPa at the worst spot'), h('div', {}, h('strong', {}, r.breakForce > 9999 ? '9999+' : Math.round(r.breakForce)), 'N to break it, about')),
      h('div', { class: 'ramp', style: `background:linear-gradient(90deg,${lg.stops.map(s => `rgb(${s.rgb.map(q => Math.round(q * 255))})`).join()})` }), h('div', { class: 'rampl' }, h('span', {}, lg.low), h('span', {}, scaleOf(r) === 'limit' ? `${lg.stops.at(-1).label}, its limit` : `${r.maxStress.toFixed(r.maxStress < 1 ? 2 : 1)} MPa, the most here`)), seg(h('div', { class: 'seg sm', style: 'margin:12px 0 0' }), [['pattern', 'Strain'], ['limit', 'Near breaking']], scaleOf(r), v => { scaleBy = v; show(r) }), h('p', { class: 'foot' }, api.quick ? 'First look. Sharpening the numbers now.' : `Bend drawn ${exaggerate < 1.5 ? 'at true size' : Math.round(exaggerate) + ' times bigger'}. ${r.cells.toLocaleString('en-US')} cells solved.`)) }
    else out.push(api.error ? h('div', { class: 'verdict warn' }, h('strong', {}, 'That did not work'), h('p', {}, api.error)) : h('p', {}, 'Working out the stress inside the part.'))
    out.push(h('div', { class: 'par', style: 'margin-top:20px' }, h('span', { class: 'lb' }, 'Push'), v, range({ min: 0, max: 100, value: Math.log10(Math.max(newtons, 1)) / 3 * 100, label: 'Force in newtons', on: x => { const n = 10 ** (x / 100 * 3); setForce(n < 10 ? +n.toFixed(1) : Math.round(n)); v.textContent = `${newtons} N, like ${kg(newtons)}` } })),
      h('div', { class: 'two', style: 'grid-template-columns:repeat(3,1fr)' }, DIRS.map(([id, t, d]) => h('button', { class: 'go' + (d.every((q, i) => Math.abs(q - dir[i]) < .02) ? ' main' : ''), style: 'min-height:44px;font-size:15px', onclick: () => { dir = d; run() } }, t))),
      r && r.verdict.level !== 'ok' && h('button', { class: 'go main', style: 'margin-top:16px', onclick: () => app.ask(`The strength test says the part "${part.name}" is too weak: ${r.verdict.title}. With ${newtons} N pushing along [${dir.map(q => q.toFixed(1))}] in ${mat.id}, peak stress ${r.maxStress.toFixed(1)} MPa near x ${r.weakestAt.map(q => q.toFixed(0)).join(', y ').replace(/, y (?=[^,]*$)/, ', z ')} mm, safety ${r.safety.toFixed(2)}. Make it stronger there without changing how it fits.`) }, icon('spark'), 'Ask Caddy to make it stronger'),
      h('h3', {}, 'Made of'), h('div', { class: 'opts' }, Object.values(S.materials).map(m => h('button', { style: mat.id === m.id ? 'background:#fff;color:var(--ink)' : '', 'aria-pressed': mat.id === m.id, onclick: () => { mat = { ...mat, id: m.id }; run() } }, m.label.replace(/ \(.*| 6061.*/, '')))))
    if (S.materials[mat.id]?.printed) { const iv = h('span', { class: 'v' }, `${mat.infill}%`), wv = h('span', { class: 'v' }, String(mat.walls)); out.push(h('div', { class: 'par', style: 'margin-top:16px' }, h('span', { class: 'lb' }, 'Infill'), iv, range({ min: 15, max: 100, step: 5, value: mat.infill, label: 'Infill percent', on: x => { iv.textContent = `${x}%` }, done: x => { mat = { ...mat, infill: x }; run() } })), h('div', { class: 'par' }, h('span', { class: 'lb' }, 'Wall lines'), wv, range({ min: 1, max: 8, step: 1, value: mat.walls, label: 'Wall lines', on: x => { wv.textContent = x }, done: x => { mat = { ...mat, walls: x }; run() } }))) }
    if (list.length > 1) out.push(h('h3', {}, 'Part'), h('ul', {}, list.map(p => h('li', {}, h('button', { class: 'li' + (p === part ? ' now' : ''), onclick: () => pick(p) }, h('i', { style: `background:${p.color || '#dfe4ec'}` }), p.name)))))
    out.push(h('p', { class: 'foot' }, S.mod.about)); return out
  }

  const api = {
    async enter() { stage.look(null); if (kind === 'move') await startPhysics(); else await startStress() },
    leave() { token++; work++; S?.stop(); clear(); stage.physics(null); stage.look(null); phys?.dispose(); phys = null; live = null; app.hud(); stage.st.slow = 1; api.result = null },
    panel() { return [seg(h('div', { class: 'seg sm', role: 'tablist' }), [['move', 'Play with it'], ['stress', 'Stress test']], kind, v => { api.leave(); kind = v; tool = v === 'move' ? 'grab' : 'turn'; app.render(true); app.dock(); api.enter() }), ...(kind === 'move' ? movePanel() : stressPanel())] },
    stress(name) { api.leave(); kind = 'stress'; part = { name }; tool = 'turn'; app.dock(); app.render(true); return api.enter() },
    tools(T) {
      if (kind === 'stress') return [T('turn', 'select', 'Look', () => { tool = 'turn'; aiming = null; stage.tool('select'); app.dock() }, tool === 'turn'), T('hold', 'hold', 'Hold here', () => { tool = 'hold'; stage.tool('hold'); toast('Tap where the part is held still.'); app.dock() }, tool === 'hold'), T('push', 'push', 'Push here', () => { tool = 'push'; stage.tool('push'); toast('Tap where it gets pushed.'); app.dock() }, tool === 'push'), T('home', 'home', 'Reset', () => { stage.home(); pick(part) })]
      return [T('grab', 'hand', 'Grab', () => { tool = 'grab'; stage.tool('grab'); app.dock() }, tool === 'grab'), T('poke', 'poke', 'Poke', () => { tool = 'poke'; stage.tool('poke'); app.dock() }, tool === 'poke'), T('drop', 'drop', 'Drop', () => { phys?.drop(drops); face.feel('unsure', 1.5); stage.wake() }), T('slow', 'slow', 'Slow', () => { slow = !slow; stage.st.slow = slow ? .2 : 1; app.dock() }, slow), T('reset', 'reset', 'Reset', () => { tilt = 0; gravity = 'earth'; phys?.setTilt(0); phys?.setGravity('earth'); phys?.reset(); stage.home(); app.render() })]
    },
    // Taps on the model while stress testing choose where it is held and pushed.
    tap(hit) {
      if (kind !== 'stress' || !part) return false; if (tool === 'turn') { if (hit && hit.part.name !== part.name && hit.part.kind !== 'bought') pick(hit.part); return true }
      if (!hit || hit.part.name !== part.name) { toast('Tap on the part you are testing.'); return true }
      const spot = { point: hit.local, normal: hit.localNormal, centre: hit.local }; if (tool === 'hold') hold = [spot]; else { push = { ...spot, radius: Math.max(2, Math.min(...part.box.size) * .22) }; dir = hit.localNormal.map(v => -v) }
      tool = 'turn'; stage.tool('select'); app.dock(); run(); return true
    },
    frame() { if (kind !== 'move' || !phys) return; const k = phys.held(); stage.st.marks = k ? [{ kind: 'band', at: k.from, to: k.to, text: `${k.newtons.toFixed(1)} N` }] : []; if (++tick % 5 === 0) readout() },
  }
  return api
}
