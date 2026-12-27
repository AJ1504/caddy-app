import { createKernel } from './kernel/client.js'
import { getLast, keepLast } from './last.js'
import { createAgent } from './agent/client.js'
import { createMemory } from './agent/memory.js'
import { designs } from './designs/index.js'
import { createStage } from './stage.js'
import { createFace } from './face.js'
import { save, slug, zip } from './save.js'
import { shops, disclosure } from './shops.js'
import { $, h, store, toast, range, seg } from './ui/dom.js'
import { icon } from './ui/icons.js'
import { createTry } from './ui/try.js'

const body = document.body, panel = $('#panel'), log = $('#log'), dlg = $('#dlg'), phone = matchMedia('(max-width:900px)')
let D = null, built = null, report = null, mode = 'design', buildTab = 'steps', busy = false, shots = [], found = {}, past = [], future = [], spot = null, tool = 'select', sectionAxis = 2

const memory = createMemory(globalThis.localStorage), face = createFace($('#face')), kernel = createKernel()
const stage = createStage($('#gl'), $('#over'), {
  onPick: p => { face.feel('curious', 2); lookAt(p?.name); if (mode === 'design') render() }, onSpot: s => { spot = s; chips(); if (s) { lookAt(s.part); sheet('chat'); if (!phone.matches) $('#text').focus() } },
  onTap: hit => mode === 'try' && sim.tap(hit), onMeasure: m => m.length === 1 && toast('Now tap the second point.'), onFrame: () => mode === 'try' && sim.frame(),
})
if (!stage) { body.classList.add('no-gl'); $('#loadmsg').textContent = 'Turn on WebGL in this browser to see the 3D view.' }
const app = { stage, face, h, icon, toast, get D() { return D }, get built() { return built }, get phone() { return phone.matches }, render: () => render(), ask: t => ask(t), dock: () => dock(), lookAt: n => lookAt(n), hud: (...k) => hud(...k), kernel }
const sim = createTry(app)

function lookAt(name) { const w = name && stage?.where(name); if (!w) return face.look(null); const b = $('#face').getBoundingClientRect(), x = w.x - b.left - b.width / 2, y = b.top + b.height / 2 - w.y, m = Math.max(Math.hypot(x, y), 1); face.look({ x: x / m * .5, y: y / m * .4 }); clearTimeout(lookAt.t); lookAt.t = setTimeout(() => face.look(null), 3500) }

// ---------- layout ----------
// The model is framed in whatever space the panels leave free.
function frameView() {
  if (!stage) return; const W = innerWidth, H = innerHeight, box = s => { const e = $(s); return e && !e.hidden && e.offsetWidth && getComputedStyle(e).display !== 'none' ? e.getBoundingClientRect() : null }
  if (phone.matches) { const p = body.classList.contains('playing') ? box('.player') : box('#chat') || box('#side') || box('#ask'); stage.insets({ l: 0, r: box('#dock') ? 58 : 0, t: 110, b: H - (p?.top ?? H) + 6 }) }
  else { const l = box('#chat')?.right ?? 0, r = box('#side') ? W - box('#side').left : 0; stage.insets({ l, r, t: 76, b: 96 }); body.classList.add('shifted'); body.style.setProperty('--mid', (l + W - r) / 2 + 'px'); body.style.setProperty('--l', l + 'px'); body.style.setProperty('--ch', $('#chat').offsetHeight + 'px') }
  if (phone.matches) body.classList.remove('shifted'); stage.wake(450)
}
new ResizeObserver(frameView).observe($('#side')); new ResizeObserver(frameView).observe($('#chat')); addEventListener('resize', frameView); phone.onchange = () => { sheet(body.dataset.sheet); render(); frameView() }
const PANEL = { design: 'Sizes', try: 'Test', build: 'Build', learn: 'Learn' }
const sheet = v => { body.dataset.sheet = v; const s = $('#sheettabs'); if (s.value !== v) s.set?.(v); frameView() }
const tabs = () => seg($('#sheettabs'), [['chat', 'Caddy'], ['panel', PANEL[mode]], ['none', 'Hide']], body.dataset.sheet, v => sheet(v))
seg($('#modes'), [['design', 'Design'], ['try', 'Try it'], ['build', 'Build it'], ['learn', 'Learn']], 'design', v => go(v))
async function go(m) {
  if (m === mode) return; if (mode === 'try') sim.leave(); if (mode === 'build' && stage.st.play) stopPlay(); if (mode === 'learn') { lessonAt = null; stage.move(false); stage.look(null) } stage.bed?.(null)
  mode = m; body.dataset.mode = m; stage.st.view = m; $('#modes').set(m); tool = 'select'; stage.tool('select'); stage.select(null); spot = null; chips(); fly(null); hud(); tabs(); if (phone.matches) sheet('panel')
  render(true); dock(); if (m === 'try' && D) await sim.enter(); frameView()
}
function hud(...kids) { $('#hud').replaceChildren(...kids.filter(Boolean)); stage?.wake(300) }
function fly(el) { const f = $('#flyout'); f.hidden = !el; f.replaceChildren(...(el ? [el].flat() : [])); stage?.wake(200) }

// ---------- design state ----------
const values = d => Object.fromEntries(d.params.map(p => [p.key, p.value]))
const loading = (msg, frac) => { const l = $('#load'); l.classList.toggle('off', !msg); if (msg) $('#loadmsg').textContent = msg; l.classList.toggle('spin', !!msg && frac == null); if (frac != null) l.querySelector('b').style.width = frac * 100 + '%'; stage?.wake(700) }
kernel.onProgress(f => f < 1 && loading('Loading the CAD engine', f))
async function build(d) {
  loading('Building', null)
  try { return { ok: true, out: await kernel.build(d.code, values(d)) } } catch (e) { return e.name === 'Superseded' ? { ok: false, old: true, error: 'Superseded' } : { ok: false, error: e.message || String(e) } } finally { loading(null) }
}
function put(d, out, { keepView, record = true, reveal, same } = {}) {
  if (record && D) { past.push(JSON.stringify(D)); if (past.length > 40) past.shift(); future = [] }
  if (D?.name !== d.name) found = {}
  D = d; built = out; report = null; if (stage?.st.play) stopPlay(); if (mode === 'try') sim.leave(); stage?.show(out.parts, out.motion, { keepView: keepView || same, reveal }); $('#title').textContent = d.name; $('#save').disabled = false
  store.set('design', d); keepLast(d, out); memory.lastProject = d.name; undoState(); render(!keepView); dock(); if (mode === 'try') sim.enter()
  kernel.checks({ bed: memory.bed || [220, 220, 250] }).then(r => { if (D !== d) return; report = r; if (mode === 'build' && buildTab === 'print') render() }).catch(() => {})
}
const undoState = () => { $('#undo').disabled = !past.length; $('#redo').disabled = !future.length }
async function hop(from, to) { if (!from.length || busy) return; to.push(JSON.stringify(D)); const d = JSON.parse(from.pop()), r = await build(d); if (r.ok) put(d, r.out, { keepView: d.name === D.name, record: false }); undoState() }
$('#undo').append(icon('undo')); $('#redo').append(icon('redo')); $('#settings').append(icon('settings')); $('#undo').onclick = () => hop(past, future); $('#redo').onclick = () => hop(future, past)
addEventListener('keydown', e => { if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || /INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return; e.preventDefault(); e.shiftKey ? hop(future, past) : hop(past, future) })

let slide = 0, from = null
function setParam(key, v, live) {
  const p = D.params.find(p => p.key === key); v = Math.min(p.max, Math.max(p.min, +v)); if (!Number.isFinite(v)) return
  from ??= JSON.stringify(D); p.value = v; clearTimeout(slide)
  slide = setTimeout(async () => { const d = structuredClone(D), r = await build(d); if (r.old) return; const was = from; from = null; if (!r.ok) { face.feel('unsure', 3); const o = JSON.parse(was); for (const q of D.params) q.value = o.params.find(x => x.key === q.key).value; render(); return toast('That size breaks the shape, so I put it back.') } past.push(was); future = []; const at = document.activeElement?.id; put(d, r.out, { keepView: true, record: false }); if (at) document.getElementById(at)?.focus() }, live ? 130 : 0)
}
async function openStarter(id) {
  const x = designs.find(q => q.id === id) || designs[0]; dlg.close?.(); const d = structuredClone((await x.load()).default), r = await build(d)
  if (r.ok) { put(d, r.out, { reveal: true }); face.feel('delighted', 1.6) } else if (!r.old) toast(r.error)
}

// ---------- right panel ----------
function render(swap) {
  if (!D) return; const v = mode === 'try' ? sim.panel() : mode === 'build' ? buildPanel() : mode === 'learn' ? learnPanel() : designPanel(); const top = panel.scrollTop
  panel.replaceChildren(...v.flat().filter(Boolean)); panel.classList.toggle('swap', !!swap); panel.scrollTop = swap ? 0 : top; $('#side').classList.toggle('fit', !phone.matches)
}
const btn = (t, i, on, cls = '', props = {}) => h('button', { class: 'go ' + cls, onclick: on, ...props }, i && icon(i), t)
const mm = v => +v.toFixed(1)
function designPanel() {
  const sel = stage?.st.sel && built.parts.find(p => p.name === stage.st.sel)
  if (sel) return [h('h2', {}, sel.name), h('p', {}, sel.kind === 'bought' ? 'You buy this one.' : 'You print this one.'),
    h('div', { class: 'facts' }, h('div', {}, h('strong', {}, sel.box.size.map(mm).join(' × ')), 'mm'), h('div', {}, h('strong', {}, (sel.volume / 1000).toFixed(1)), 'cm³')),
    btn('Ask Caddy to change it', 'spark', () => { spot = { part: sel.name }; chips(); sheet('chat'); $('#text').focus() }, 'main'), sel.kind !== 'bought' && btn('Stress test it', 'push', async () => { const n = sel.name; await go('try'); sim.stress(n) }), btn('Show only this', 'select', () => { stage.look(stage.st.look ? null : [sel.name]) }), h('h3', {}, 'Sizes'), ...sizes()]
  return [h('h2', {}, D.name), D.blurb && h('p', {}, D.blurb), ...sizes(), h('h3', {}, 'Parts'), h('ul', {}, built.parts.map(p => h('li', {}, h('button', { class: 'li', onclick: () => { stage.select(p.name); lookAt(p.name); render(true) } }, h('i', { style: `background:${p.color || '#dfe4ec'}` }), h('span', {}, p.name), h('small', {}, p.kind === 'bought' ? 'buy' : 'print'))))),
    built.warnings?.length ? h('p', { class: 'foot' }, built.warnings.join('. ') + '.') : null]
}
const sizes = () => D.params.map(p => {
  const n = h('input', { type: 'number', id: 'n-' + p.key, value: p.value, min: p.min, max: p.max, step: p.step, inputMode: 'decimal', onchange: e => { setParam(p.key, e.target.value); r.set(p.value); e.target.value = p.value } })
  const r = range({ id: 'r-' + p.key, min: p.min, max: p.max, step: p.step, value: p.value, label: p.label, on: v => { n.value = v; setParam(p.key, v, true) } })
  return h('div', { class: 'par' }, h('label', { htmlFor: 'n-' + p.key }, p.label), h('span', { class: 'v' }, n, p.unit || ''), r)
})
function buildPanel() {
  if (buildTab === 'wires' && !D.wiring?.length) buildTab = 'steps'
  const s = seg(h('div', { class: 'seg sm', role: 'tablist' }), [['steps', 'Steps'], ['parts', 'Parts'], D.wiring?.length && ['wires', 'Wiring'], ['print', 'Print']].filter(Boolean), buildTab, v => { buildTab = v; if (stage.st.play) stopPlay(); stage.bed(null); render(true) })
  return [s, ...{ steps: stepsTab, parts: partsTab, wires: wiresTab, print: printTab }[buildTab]()]
}
const stepList = steps => h('ol', {}, steps.map((s, i) => h('li', {}, h('button', { class: 'li top step', onclick: () => { if (stage.st.play?.steps !== steps) play(steps === D.steps ? 'build' : 'use'); stage.jump(i) } }, h('b', {}, String(i + 1)), h('span', {}, s.text)))))
const film = kind => btn('Save as video', 'film', async e => { const b = e.currentTarget, old = [...b.childNodes]; b.disabled = true; try { const steps = kind === 'build' ? D.steps : D.use, blob = await stage.record(kind, steps, D.name, P => { b.textContent = `Recording ${P.i + 1} of ${steps.length}` }); stage.stop(); await save(blob, `${slug(D.name)}-${kind}.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`) } catch (x) { stage.stop(); toast(x.message || 'The video could not be saved.') } b.disabled = false; b.replaceChildren(...old) })
function stepsTab() {
  if (!D.steps?.length) return [h('h2', {}, 'One piece'), h('p', {}, 'Nothing to put together. Print it and it is ready.')]
  return [btn('Play the build', 'play', () => play('build'), 'main'), film('build'), h('div', { style: 'height:8px' }), stepList(D.steps), D.wiring?.length ? btn('See the wiring', 'next', () => { buildTab = 'wires'; if (stage.st.play) stopPlay(); render(true) }) : null, ...(D.use?.length ? [h('h3', {}, 'How it works'), btn('Show me', 'play', () => play('use')), stepList(D.use)] : [])]
}
function partsTab() {
  if (!D.bom?.length) return [h('h2', {}, 'Nothing to buy'), h('p', {}, 'Everything in this design is printed.')]
  const got = store.get('got') || {}, key = b => D.name + '|' + b.name
  const csv = () => save(new Blob([['Part,Quantity,Details', ...D.bom.map(b => [b.name, b.qty, b.spec].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))].join('\r\n')], { type: 'text/csv' }), slug(D.name) + '-parts.csv').catch(e => toast(e.message))
  return [h('p', {}, 'Tick off what you own. Caddy finds listings, and you place the order in the shop.'), btn(busy === 'parts' ? 'Looking in shops' : 'Find listings for me', 'cart', findParts, 'main', { disabled: !!busy }),
    h('ul', {}, D.bom.map(b => h('li', { class: 'part' }, h('label', {}, h('input', { type: 'checkbox', checked: !!got[key(b)], onchange: e => { got[key(b)] = e.target.checked; store.set('got', got) } }), h('span', {}, h('strong', {}, `${b.qty > 1 ? b.qty + ' × ' : ''}${b.name}`), h('small', {}, b.spec || ''))),
      found[b.name]?.length ? h('div', { class: 'found' }, found[b.name].map(f => h('a', { href: f.url, target: '_blank', rel: 'noopener noreferrer' }, `${f.title}${f.shop ? ', ' + f.shop : ''}`))) : null,
      h('div', { class: 'links' }, Object.entries(shops).map(([n, u]) => h('a', { href: u(b.search || b.name), target: '_blank', rel: 'noopener noreferrer sponsored' }, n)))))), btn('Save the list', null, csv), h('p', { class: 'foot' }, 'Check size and voltage on the listing before you order. ' + disclosure)]
}
function printTab() {
  if (!report) return [h('h2', {}, 'Checking'), h('p', {}, 'Measuring walls, overhangs and collisions.')]
  const bad = report.items.filter(i => i.level === 'bad').length, warn = report.items.filter(i => i.level === 'warn').length
  return [h('div', { class: 'verdict' + (bad ? ' bad' : warn ? ' warn' : '') }, h('strong', {}, bad ? 'Fix this before printing' : warn ? 'Printable, with care' : 'Ready to print'), h('p', {}, bad || warn ? `${bad + warn} thing${bad + warn > 1 ? 's' : ''} to look at below.` : 'Measured from the real geometry on your device.')),
    bad || warn ? btn('Ask Caddy to fix it', 'spark', () => ask('Fix the problems the print check found: ' + report.items.filter(i => i.level !== 'ok').map(i => `${i.title}${i.part ? ` (${i.part})` : ''}: ${i.detail}`).join(' ')), 'main') : null,
    h('div', { class: 'two' }, btn('On the bed', 'bed', () => stage.bed(stage.st.bed ? null : memory.bed || [220, 220, 250])), btn('Get STL', 'drop', () => getStl().catch(e => toast(e.message)))), btn('Engineering drawing', 'measure', () => sheetFor()), h('div', { style: 'height:12px' }),
    ...report.items.map(i => h('button', { class: 'chk ' + i.level, onclick: () => { if (i.part) { stage.select(i.part); lookAt(i.part) } } }, icon(i.level === 'ok' ? 'check' : i.level), h('span', {}, h('strong', {}, i.title), h('p', {}, i.detail))))]
}

let W = null
function wiresTab() {
  if (!W) { import('./ui/wiring.js').then(m => { W = m; render() }).catch(() => toast('The wiring plan could not load.')); return [h('p', {}, 'Drawing the wiring plan.')] }
  const names = built.parts.map(p => p.name), told = h('p', { class: 'foot', 'aria-live': 'polite' }, 'Tap a wire to follow it.')
  const svg = W.wiringDiagram(D, { width: 280, onWire: (i, w) => { told.textContent = w ? D.wiring[i].slice(0, 2).join(' to ') + (D.wiring[i][2] ? `, ${D.wiring[i][2]} wire` : '') : 'Tap a wire to follow it.'; const on = w ? names.filter(n => D.wiring[i].slice(0, 2).join(' ').toLowerCase().includes(n.toLowerCase())) : []; stage.look(on.length ? on : null) } })
  return [svg, told, ...W.checkWiring(D).map(i => h('button', { class: 'chk ' + i.level, onclick: () => svg?.select?.(i.wires?.[0] ?? null) }, icon(i.level === 'ok' ? 'check' : i.level), h('span', {}, h('strong', {}, i.title), h('p', {}, i.detail)))), h('p', { class: 'foot' }, 'Unplug power before you touch a wire. Check the pin names printed on your own board.')]
}
// The paper version: three views, dimensions, holes, title block.
async function sheetFor(only) {
  open(h('h2', {}, 'Engineering drawing'), h('p', {}, 'Measuring edges and holes.'))
  try {
    const [Dr, views] = await Promise.all([import('./ui/drawing.js'), kernel.drawing(only ? { parts: [only] } : {})]); if (!dlg.open) return
    const o = { design: D, views, sheet: 'A3', date: new Date() }, svg = Dr.drawingSheet({ ...o, onPart: only ? null : n => sheetFor(n) }), n = slug(only || D.name), sel = h('select', { 'aria-label': 'What to draw', onchange: e => sheetFor(e.target.value || null) }, h('option', { value: '' }, 'Everything together'), ...built.parts.filter(p => p.kind !== 'bought').map(p => h('option', { value: p.name, selected: p.name === only }, p.name)))
    const get = (t, f, ext) => h('button', { class: 'btn', onclick: () => save(f(o), n + ext).catch(e => toast(e.message)) }, t)
    open(h('h2', {}, 'Engineering drawing'), h('div', { class: 'sheetbar' }, sel, get('PDF', Dr.toPDFBlob, '.pdf'), get('DXF', Dr.toDXFBlob, '.dxf')), h('div', { class: 'paper' }, svg), h('p', { class: 'foot' }, 'True size in mm. Pinch or scroll to look closer.')); dlg.classList.add('wide'); Dr.panZoom(svg)
  } catch (e) { dlg.close(); toast(e.message || 'The drawing could not be made.') }
}

// ---------- learn ----------
let L = null, lessonAt = null
function learnPanel() {
  if (!L) { import('./learn/index.js').then(m => { L = m; if (mode === 'learn') render(true) }).catch(() => toast('Lessons could not load.')); return [h('h2', {}, 'Learn'), h('p', {}, 'Getting the lessons ready.')] }
  const all = L.lessons({ design: D, built, values: values(D), checks: report }), now = all.find(l => l.id === lessonAt)
  if (!all.length) return [h('h2', {}, 'Learn'), h('p', {}, 'No lessons fit this design yet. Ask Caddy why any part is the way it is.'), btn('Ask how it works', 'spark', () => ask('Explain how this design works, simply.'), 'main')]
  if (!now) return [h('h2', {}, `Why ${D.name.toLowerCase()} works`), h('p', {}, 'Every number here comes from your design. Change a size and it changes too.'), h('ul', {}, all.map(l => h('li', {}, h('button', { class: 'li lesson', onclick: () => { lessonAt = l.id; showLesson(l); render(true) } }, h('span', {}, h('strong', {}, l.title), h('small', {}, l.live?.[0] ? `${l.live[0].label}: ${l.live[0].value} ${l.live[0].unit || ''}` : '')), icon('next')))))]
  return lessonView(now, all)
}
const showLesson = l => { stage.look(l.show?.parts?.length ? l.show.parts : null); stage.move(!!l.show?.moving); lookAt(l.show?.parts?.[0]); face.feel('curious', 2) }
function lessonView(l, all) {
  const i = all.indexOf(l), nx = all[i + 1], eng = store.get('engineer') ?? false, w = l.widget?.(h)
  const q = l.quiz && (() => { const why = h('p', { class: 'foot', 'aria-live': 'polite' }); return [h('h3', {}, l.quiz.q), h('div', { class: 'opts' }, l.quiz.options.map((o, k) => h('button', { onclick: e => { const ok = k === l.quiz.answer; e.currentTarget.style.cssText = ok ? 'background:#fff;color:var(--ink)' : 'background:var(--amber);color:var(--ink)'; why.textContent = (ok ? 'Yes. ' : 'Not quite. ') + (ok ? l.quiz.why : 'Have another go.'); face.feel(ok ? 'delighted' : 'warm', 2) } }, o))), why] })()
  return [h('button', { class: 'li', style: 'margin-top:-8px', onclick: () => { lessonAt = null; stage.look(null); stage.move(false); render(true) } }, icon('prev'), 'All lessons'), h('h2', { style: 'margin-top:8px' }, l.title), h('p', {}, l.simple), w, l.live?.length ? h('div', { class: 'facts', style: 'margin-top:18px' }, l.live.map(v => h('div', {}, h('strong', {}, `${v.value} ${v.unit || ''}`), v.label))) : null,
    l.engineer ? h('details', { class: 'eng', open: eng, ontoggle: e => store.set('engineer', e.target.open) }, h('summary', {}, 'Show the maths'), h('p', {}, l.engineer.text), l.engineer.formula && h('code', {}, l.engineer.formula), ...[l.engineer.working].flat().filter(Boolean).map(t => h('code', { class: 'work' }, t))) : null,
    l.show?.param && D.params.some(p => p.key === l.show.param) ? ((p) => { const out = h('strong', {}, `${p.value} ${p.unit || ''}`); return h('div', { class: 'par', style: 'margin-top:18px' }, h('span', {}, p.label), out, range({ min: p.min, max: p.max, step: p.step, value: p.value, label: p.label, on: v => { out.textContent = `${v} ${p.unit || ''}`; setParam(p.key, v, true) } })) })(D.params.find(p => p.key === l.show.param)) : null,
    l.show?.action === 'try' ? btn('Try it in the simulator', 'play', () => go('try')) : l.show?.action === 'stress' ? btn('Stress test it', 'push', async () => { const n = l.show.parts?.[0]; await go('try'); sim.stress(n) }) : null, q, nx ? btn(`Next: ${nx.title}`, null, () => { lessonAt = nx.id; showLesson(nx); render(true) }, 'main', { style: 'margin-top:20px' }) : null]
}

// ---------- tools ----------
const T = (id, i, t, on, pressed) => h('button', { class: 'tool', id: 'tool-' + id, 'aria-pressed': !!pressed, onclick: on }, icon(i), t)
const pick = t => { tool = tool === t && t !== 'select' ? 'select' : t; stage.tool(['measure', 'change'].includes(tool) ? tool : 'select'); if (tool !== 'section') stage.section(1); if (tool !== 'explode') stage.explode(0); dock()
  fly(tool === 'explode' ? range({ min: 0, max: 1, value: 0, label: 'Take apart', on: v => stage.explode(v) }) : tool === 'section' ? [seg(h('div', { class: 'seg sm' }), [[0, 'X'], [1, 'Y'], [2, 'Z']], sectionAxis, a => { sectionAxis = a; stage.section(stage.st.section, a) }), range({ min: .02, max: 1, value: .55, label: 'Cut position', on: v => stage.section(v, sectionAxis) })] : null)
  if (tool === 'explode') { const r = $('#flyout input'); r.set(1); stage.explode(1) } if (tool === 'section') stage.section(.55, sectionAxis)
  if (tool === 'measure') toast('Tap two points on the model.'); if (tool === 'change') toast('Tap the spot you want changed.') }
function dock() {
  const d = $('#dock'); d.hidden = mode === 'build' && !!stage?.st.play
  d.replaceChildren(...(mode === 'try' ? sim.tools(T) : [mode === 'design' && T('select', 'select', 'Select', () => pick('select'), tool === 'select'), mode === 'design' && T('change', 'change', 'Change', () => pick('change'), tool === 'change'), T('measure', 'measure', 'Measure', () => pick('measure'), tool === 'measure'), T('section', 'section', 'Inside', () => pick('section'), tool === 'section'), T('explode', 'explode', 'Apart', () => pick('explode'), tool === 'explode'), mode === 'design' && T('sizes', 'sizes', 'Sizes', () => { stage.st.dims = !stage.st.dims; stage.wake(); dock() }, stage?.st.dims), T('home', 'home', 'Reset', () => { stage.home(); stage.look(null); stage.select(null); pick('select'); render() })]).filter(Boolean)); frameView()
}

// ---------- build player ----------
function play(kind) {
  const steps = kind === 'build' ? D.steps : D.use; if (!steps?.length) return; if (mode !== 'build') go('build'); buildTab = 'steps'; pick('select'); stage.bed(null); body.classList.add('playing')
  const cap = h('p', {}), dots = h('span', { class: 'dots' }, steps.map(() => h('b'))), prev = h('button', { class: 'ic', 'aria-label': 'Previous step', onclick: () => stage.step(-1) }, icon('prev')), tg = h('button', { class: 'ic', 'aria-label': 'Play or pause', onclick: () => stage.toggle() })
  hud(h('div', { class: 'player', 'data-glass': '' }, cap, h('div', {}, prev, tg, h('button', { class: 'ic', 'aria-label': 'Next step', onclick: () => stage.step(1) }, icon('next')), dots, h('button', { class: 'ic', 'aria-label': 'Close', onclick: () => stopPlay() }, icon('close')))))
  stage.play(kind, steps, P => { cap.textContent = P.steps[P.i].text; tg.replaceChildren(icon(P.playing ? 'pause' : 'play')); [...dots.children].forEach((b, i) => b.classList.toggle('done', i <= P.i)); prev.disabled = !P.i; document.querySelectorAll('.step').forEach(e => e.classList.toggle('now', e.closest('ol') === (kind === 'build' ? panel.querySelector('ol') : [...panel.querySelectorAll('ol')].at(-1)) && +e.querySelector('b').textContent === P.i + 1)); lookAt((P.steps[P.i].add || P.steps[P.i].look)?.[0]) })
  face.feel('warm'); dock(); frameView()
}
function stopPlay() { stage.stop(); body.classList.remove('playing'); hud(); document.querySelectorAll('.step.now').forEach(e => e.classList.remove('now')); dock(); frameView() }

// ---------- chat ----------
const say = (cls, ...kids) => { const e = h('div', { class: cls }, ...kids); log.append(e); log.scrollTop = log.scrollHeight; return e }
const agent = createAgent({ memory, getDesign: () => D, async build(d) { const r = await build(d); if (!r.ok) return { ok: false, error: r.error }; agent.out = r.out; let rep = { items: [], clashes: [] }; try { rep = await kernel.checks({ bed: memory.bed || [220, 220, 250] }) } catch {} return { ok: true, report: { clashes: rep.clashes, warnings: r.out.warnings, checks: rep.items.filter(i => i.level !== 'ok') } } } })
function handler(end) {
  let it = null, st = null
  const status = t => { if (!t) { st?.remove(); st = null; return } if (!st) st = say('st'); st.textContent = t; log.append(st); log.scrollTop = log.scrollHeight }
  status('Thinking'); face.v.think()
  return e => {
    if (e.type === 'mood') face.feel(e.name)
    else if (e.type === 'say') { if (!it) it = say('it'); it.textContent = e.text; face.v.speak(); if (st) log.append(st); log.scrollTop = log.scrollHeight }
    else if (e.type === 'status') { status(e.text); face.v.work() }
    else if (e.type === 'look') { lookAt(e.part); stage.select(e.part) }
    else if (e.type === 'ask') say('opts', (e.options || []).map(o => h('button', { onclick: () => ask(o) }, o)))
    else if (e.type === 'remember') { status(null); say('note', `I'll remember: ${e.text}`) }
    else if (e.type === 'design') { const same = D?.name === e.design.name; put(structuredClone(e.design), agent.out, { keepView: same, reveal: !same }); face.feel('delighted', 2.5); say('opts', h('button', { onclick: () => go('try') }, 'Try it out'), e.design.steps?.length ? h('button', { onclick: () => play('build') }, 'How do I build it?') : null, e.design.bom?.length ? h('button', { onclick: () => { buildTab = 'parts'; mode === 'build' ? render(true) : go('build') } }, 'What do I buy?') : null) }
    else if (e.type === 'parts') { for (const i of e.items) (found[i.name] ??= []).push(i); if (mode === 'build') render() }
    else if (e.type === 'error') { status(null); face.feel('deflated', 4); say('err', e.message || e.text) }
    else if (e.type === 'done') { status(null); face.v.idle(); end() }
  }
}
const lock = v => { busy = v; $('#send').replaceChildren(icon(v ? 'stop' : 'send')); $('#send').ariaLabel = v ? 'Stop' : 'Send' }
async function ask(text) {
  text = text.trim(); if (!text && !shots.length || busy) return; sheet('chat')
  const images = shots, s = spot; shots = []; spot = null; stage.st.spot = null; if (tool === 'change') pick('select'); say('me', images.map(i => h('img', { src: i.url, alt: 'Your photo' })), s ? `${s.part}: ${text}` : text); $('#text').value = ''; grow(); chips()
  const quick = !images.length && !s && D && agent.tryLocal?.(text, D)
  if (quick) { setParam(quick.key, quick.value); face.feel('warm', 2); face.v.accent('soft-nod'); say('it', quick.say); render(); return }
  const where = s ? `About the part "${s.part}"${s.local ? `, at the spot x ${mm(s.local[0])}, y ${mm(s.local[1])}, z ${mm(s.local[2])} mm on the face pointing ${s.normal.map(v => v.toFixed(1)).join(', ')}` : ''}: ` : ''
  lock('chat'); const end = () => lock(false)
  try { await agent.send({ text: where + (text || 'Make this.'), images: images.map(({ mime, b64 }) => ({ mime, b64 })), persona: memory.persona, power: memory.power }, handler(end)) } catch (e) { log.querySelectorAll('.st').forEach(x => x.remove()); face.feel('deflated', 4); face.v.idle(); say('err', e.message || 'Something went wrong. Please try again.') } end()
}
async function findParts() { if (busy) return; lock('parts'); found = {}; render(); try { await agent.findParts(D, handler(() => {})) } catch (e) { toast(e.message || 'No listings found. The shop links below still work.') } log.querySelectorAll('.st').forEach(x => x.remove()); lock(false); face.v.idle(); if (mode === 'build') render() }
$('#ask').onsubmit = e => { e.preventDefault(); if (busy) { agent.stop(); lock(false); face.v.idle(); return } ask($('#text').value) }
const grow = () => { const t = $('#text'); t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; stage?.wake(100) }
$('#text').oninput = () => { grow(); if (!busy) face.v.listen() }; $('#text').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !phone.matches) { e.preventDefault(); $('#ask').requestSubmit() } }
$('#text').onfocus = () => { if (phone.matches) { body.classList.add('typing'); sheet('chat') } }; $('#text').onblur = () => { body.classList.remove('typing'); if (!busy) face.v.idle(); frameView() }
function chips() { $('#ctx').replaceChildren(...[spot && h('button', { type: 'button', 'aria-label': `Stop pointing at ${spot.part}`, onclick: () => { spot = null; stage.st.spot = null; chips() } }, spot.part, icon('close')), ...shots.map((s, i) => h('button', { type: 'button', class: 'ph', 'aria-label': 'Remove photo', onclick: () => { shots.splice(i, 1); chips() } }, h('img', { src: s.url, alt: '' })))].filter(Boolean)); $('#text').placeholder = spot ? 'What should change here?' : D ? 'Ask for a change' : 'What do you want to make?'; stage?.wake(200) }
async function addPhotos(files) { for (const f of [...files].filter(f => f.type.startsWith('image/')).slice(0, 3 - shots.length)) try { const b = await createImageBitmap(f), k = Math.min(1, 1024 / Math.max(b.width, b.height)), c = h('canvas', { width: b.width * k, height: b.height * k }); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); const url = c.toDataURL('image/jpeg', .82); shots.push({ url, mime: 'image/jpeg', b64: url.split(',')[1] }) } catch { toast('That picture could not be read.') } chips() }
$('label.ic').append(icon('camera')); $('#photo').onchange = e => { addPhotos(e.target.files); e.target.value = '' }; $('#text').onpaste = e => { if (e.clipboardData.files.length) addPhotos(e.clipboardData.files) }
body.ondragover = e => e.preventDefault(); body.ondrop = e => { e.preventDefault(); addPhotos(e.dataTransfer.files) }

// ---------- dialogs ----------
const open = (...kids) => { dlg.classList.remove('wide'); dlg.replaceChildren(h('button', { class: 'ic close', 'aria-label': 'Close', onclick: () => dlg.close() }, icon('close')), ...kids.flat().filter(Boolean)); if (!dlg.open) dlg.showModal() }
dlg.onclick = e => { if (e.target === dlg) dlg.close() }
$('#open').onclick = () => open(h('h2', {}, 'Open a design'), h('p', {}, 'Start from one of these, or tell Caddy what you want.'), h('div', { class: 'pick' }, designs.map(d => h('button', { onclick: () => openStarter(d.id) }, h('strong', {}, d.name), h('span', {}, d.blurb)))),
  h('h3', {}, 'Open a saved project'), h('input', { type: 'file', accept: '.json', 'aria-label': 'Open a Caddy project file', onchange: async e => { try { const d = JSON.parse(await e.target.files[0].text()); if (!d.code || !Array.isArray(d.params)) throw 0; const r = await build(d); if (!r.ok) throw 0; put(d, r.out, { reveal: true }); dlg.close() } catch { toast('That file is not a Caddy project.') } } }))
const getStl = async () => save(await zip((await kernel.stl()).map(f => ({ name: slug(f.name) + '.stl', blob: f.blob }))), slug(D.name) + '-stl.zip')
$('#save').onclick = () => { const opt = (t, s, fn) => h('button', { onclick: async e => { const b = e.currentTarget; b.disabled = true; try { if (await fn(b) === 'stay') return; dlg.close(); face.feel('delighted', 2) } catch (x) { toast(x.message || 'Not saved.') } b.disabled = false } }, h('strong', {}, t), h('span', {}, s)), n = slug(D.name)
  open(h('h2', {}, 'Save files'), h('div', { class: 'pick' }, opt('For 3D printing', 'STL files, laid flat, in a zip', getStl), opt('For CAD software', 'One STEP file with every part', async () => save(await kernel.step(), n + '.step')), opt('Picture', 'A studio photo of this view', async b => { const t = b.querySelector('span'); await save(await stage.S.still(...(phone.matches ? [1600, 1200] : [2560, 1920]), { samples: phone.matches ? 48 : 96, onProgress: f => { t.textContent = `Developing ${Math.round(f * 100)}%` } }), n + '.png') }), opt('Drawing', 'Dimensioned sheet as PDF or DXF', () => new Promise(r => setTimeout(() => { sheetFor(); r('stay') }))), opt('Caddy project', 'Open it again later', () => save(new Blob([JSON.stringify(D)], { type: 'application/json' }), n + '.caddy.json')))) }
const radios = (name, now, opts, set) => h('div', { class: 'rad' }, opts.map(([v, t, s]) => h('label', {}, h('input', { type: 'radio', name, value: v, checked: v === now, onchange: () => set(v) }), h('span', {}, t, h('small', {}, s)))))
function settings() {
  const facts = memory.list(), add = h('input', { id: 'memadd', placeholder: 'My printer is an Ender-3', 'aria-label': 'Something Caddy should remember', maxLength: 200 }), MOOD = { mentor: 'warm', hype: 'curious', blunt: 'calm' }
  open(h('h2', {}, 'Caddy'), h('h3', {}, 'What Caddy remembers'), h('p', {}, facts.length ? 'Saved in this browser and sent along with your messages, so answers fit you.' : 'Nothing yet. Tell Caddy about your printer, tools or skill level.'),
    h('ul', { class: 'mem' }, facts.map(f => h('li', {}, h('span', {}, f.text), h('button', { class: 'ic', 'aria-label': 'Forget: ' + f.text, onclick: () => { memory.remove(f.id); settings() } }, icon('close'))))),
    h('form', { class: 'addmem', onsubmit: e => { e.preventDefault(); if (!add.value.trim()) return; memory.add(add.value) ? settings() : toast('Caddy will not keep that. Leave out passwords and contact details.') } }, add, h('button', { class: 'btn' }, 'Add')), facts.length ? h('button', { class: 'btn quiet', style: 'margin-top:8px', onclick: () => { memory.clear(); settings() } }, 'Forget everything') : null,
    h('h3', {}, 'Personality'), radios('persona', memory.persona || 'mentor', [['mentor', 'Patient teacher', 'Explains why, one step at a time'], ['hype', 'Hype friend', 'Big energy, celebrates your wins'], ['blunt', 'Straight talker', 'Short answers, tells you when an idea is bad']], v => { memory.persona = v; face.v.setRestingMood(MOOD[v]); face.feel(v === 'hype' ? 'delighted' : v === 'blunt' ? 'neutral' : 'warm', 2) }),
    h('h3', {}, 'Effort'), radios('power', memory.power || 'auto', [['saver', 'Quick', 'Best for simple parts'], ['auto', 'Balanced', 'Works harder when a design needs it'], ['max', 'Best', 'Slower, for complicated machines']], v => { memory.power = v }))
}
$('#settings').onclick = settings
let idle; const awake = () => { clearTimeout(idle); idle = setTimeout(() => { if (!busy) { face.feel('docile'); awake.z = 1 } }, 9e4); if (awake.z) { awake.z = 0; face.feel(null) } }; addEventListener('pointerdown', awake); addEventListener('keydown', awake); awake()

// ---------- start ----------
{
  lock(false); tabs(); dock(); chips(); frameView(); if (memory.persona) face.v.setRestingMood({ mentor: 'warm', hype: 'curious', blunt: 'calm' }[memory.persona] || 'warm')
  const back = memory.list().length || memory.lastProject, ids = designs.map(d => d.id), hash = () => location.hash.slice(1)
  say('it', back ? `Good to see you again.${memory.lastProject ? ` Last time we had ${memory.lastProject} open.` : ''} What are we making?` : "Hi, I'm Caddy. Tell me what you want to make. Or press Try it and drive this one around.")
  if (!back) say('opts', ['A phone stand for my charger', 'A small crane that really lifts'].map(t => h('button', { onclick: () => ask(t) }, t)))
  let first = null; try { first = sessionStorage.getItem('caddy.ask'); sessionStorage.removeItem('caddy.ask') } catch {}
  const saved = store.get('design')
  // Something to look at and turn straight away: the last design if this browser kept it, otherwise the ready-made rover.
  const mine = !ids.includes(hash()) && saved?.code ? saved : null, wantsRover = !mine && (!ids.includes(hash()) || hash() === 'rover')
  let early = false; const peek = (async () => { const x = mine ? await getLast(mine) : wantsRover ? await import('./hero/mesh.js').then(async m => ({ parts: await m.parts(), motion: m.motion })) : null; if (x && !built && stage) { early = true; stage.show(x.parts, x.motion, { reveal: true }) } })().catch(() => {})
  ;(async () => {
    const start = async d => { const r = await build(d); if (r.ok) { await peek; put(d, r.out, { reveal: !early, same: early }) } return r }
    if (!mine || !(await start(mine)).ok) { const id = ids.includes(hash()) ? hash() : 'rover', r = await start(structuredClone((await designs.find(q => q.id === id).load()).default)); if (!r.ok && !r.old) toast(r.error) }
    if (first) ask(first)
  })()
  addEventListener('hashchange', () => { if (ids.includes(hash())) openStarter(hash()) })
}
