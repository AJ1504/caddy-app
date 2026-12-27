// Caddy's working loop in the page: think, build, check, repair. Knows nothing about the UI; it only sends events.
import { createParser, applyEdit, validateDesign, looseJson, keepReal } from '../../shared/protocol.js'
import { systemPrompt, composeTurn, composeParts, PARTS_SYSTEM } from '../../shared/prompt.js'
import { classify, isComplex, route } from '../../shared/models.js'
import { createMemory } from './memory.js'

const REPAIRS = 2
const oops = (code, message) => Object.assign(Error(message), { code })

// ---------- transports ----------
// A transport is async (job, {onText(delta), onUsage, signal}) -> {cut} or {items} for parts. It throws {code,message}.
async function viaServer(job, how) {
  try { return await oneCall(job, how) } catch (e) { if (e.code !== 'human' || job.human) throw e }
  const { human } = await import('./human.js'); let token; try { token = await human() } catch (e) { throw oops('human', e.message) }
  return oneCall({ ...job, human: token }, how)
}
async function oneCall(job, { onText, onUsage, signal }) {
  let r
  try { r = await fetch('./api/agent', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(job), signal }) } catch (e) { if (signal?.aborted) throw e; throw oops('offline', 'Caddy could not be reached. Check your connection. Sliders and exports still work.') }
  if (!r.headers.get('content-type')?.includes('text/event-stream') || !r.body) {
    const j = await r.json().catch(() => null)
    throw oops(j?.code || (r.status === 404 ? 'not_configured' : 'server'), j?.message || (r.status === 413 ? 'That is too much to send at once. Use fewer or smaller pictures.' : r.status === 404 ? "Caddy's AI is not switched on for this site yet." : 'Caddy could not answer just now. Try again in a moment.'))
  }
  const rd = r.body.getReader(), dec = new TextDecoder(), out = {}; let buf = '', ended = false, fail = null
  const eat = l => {
    if (!l.startsWith('data:')) return
    let e; try { e = JSON.parse(l.slice(5)) } catch { return }
    if (e.t === 'text') onText?.(e.d); else if (e.t === 'usage') onUsage?.(e); else if (e.t === 'parts') out.items = e.items
    else if (e.t === 'error') fail = oops(e.code, e.message); else if (e.t === 'end') { ended = true; out.cut = !!e.cut }
  }
  try {
    for (;;) { const { done, value } = await rd.read(); buf += done ? '\n' : dec.decode(value, { stream: true }); const ls = buf.split('\n'); buf = ls.pop(); ls.forEach(eat); if (done) break }
  } catch (e) { if (signal?.aborted) throw e; throw oops('offline', 'The connection dropped part way. Try again.') }
  if (fail) throw fail
  if (!ended) throw oops('offline', 'The connection dropped part way. Try again.')
  return out
}

// Inside a Claude artifact there is no server; the viewer's own Claude plan answers.
export function claudeHost() { try { const c = globalThis.window?.claude; return typeof c?.use === 'function' ? c : null } catch { return null } }
const SAMPLE_ERRORS = {
  not_granted: 'Caddy needs your permission to use Claude here. Reload the page and allow it.', rate_limited: 'Claude is at its limit for now. Wait a little and try again.',
  session_expired: 'Sign in to Claude again, then retry.', refused: 'Caddy cannot help with that one.', images_unavailable: 'Pictures cannot be sent from this view. Describe the shape instead.', image_rejected: 'That picture could not be used. Try a different one.',
}
const blob = m => new Blob([Uint8Array.from(atob(m.b64), c => c.charCodeAt(0))], { type: m.mime })
async function viaClaude(job, { onText, onUsage, signal }) {
  try {
    const sample = await claudeHost().use('sample'); if (!sample) throw { code: 'not_granted' }
    const own = () => onUsage?.({ model: 'your Claude plan', usd: 0, in: 0, out: 0, cached: 0 })
    if (job.task === 'parts') {
      const lim = await sample.limits?.().catch(() => null); if (lim && !lim.webSearch) throw oops('unsupported', 'Live part search is not available here.')
      const r = await sample(`${PARTS_SYSTEM}\n\n${composeParts(job.design)}`, { webSearch: true, modelTier: 'default', cache: false, signal }); own()
      const at = r.text.search(/\[\s*\{/); return { items: keepReal(at < 0 ? [] : looseJson(r.text.slice(at)), r.sources || []) }
    }
    const n = job.images?.length || 0, kind = classify(job.text, !!job.design, n), tier = route({ kind, power: job.power, attempt: job.attempt, complex: isComplex(job.text, n) })
    let seen = 0; const more = t => { if (t.length > seen) { const d = t.slice(seen); seen = t.length; onText?.(d) } }
    const r = await sample([{ role: 'user', content: `${systemPrompt()}\n\n${composeTurn(job)}` }], { onText: ({ text }) => more(text), signal, cache: false, modelTier: tier === 'best' ? 'complex' : 'default', ...(n ? { images: job.images.map(blob) } : {}) })
    more(r.text); own(); return { cut: !!r.truncated }
  } catch (e) {
    if (signal?.aborted || e?.code === 'cancelled') throw e
    if (e?.code === 'unsupported') throw e
    throw oops(e?.code || 'upstream', SAMPLE_ERRORS[e?.code] || 'Claude could not answer just now. Try again in a moment.')
  }
}
const pick = () => claudeHost() ? viaClaude : viaServer

// ---------- free edits ----------
const FILLER = new Set('please can could would you caddy make set change adjust put it its this the to a an be by bit little slightly of is should my i want need now just at'.split(' '))
const UP = new Set(['increase', 'raise', 'grow']), DOWN = new Set(['decrease', 'reduce', 'lower', 'shrink'])
// word -> [possible dimensions, direction]. Direction 0 means "60 mm wide": an exact size.
const DIMS = {
  wide: [['width'], 0], wider: [['width'], 1], narrower: [['width'], -1], tall: [['height'], 0], high: [['height'], 0], taller: [['height'], 1], higher: [['height'], 1],
  long: [['length'], 0], longer: [['length'], 1], shorter: [['height', 'length'], -1], thick: [['thickness'], 0], thicker: [['thickness'], 1], thinner: [['thickness'], -1],
  deep: [['depth'], 0], deeper: [['depth'], 1], shallower: [['depth'], -1], bigger: [[], 1], larger: [[], 1], smaller: [[], -1],
}
const UNITS = { mm: 1, millimeter: 1, millimeters: 1, millimetre: 1, millimetres: 1, cm: 10, centimeter: 10, centimeters: 10, centimetre: 10, centimetres: 10, in: 25.4, inch: 25.4, inches: 25.4, '"': 25.4 }
const stem = w => ({ dia: 'diameter', walls: 'wall', wheels: 'wheel', gears: 'gear' })[w] || (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)
const tokens = p => new Set(`${p.label} ${p.key.replace(/([a-z])([A-Z])/g, '$1 $2')}`.toLowerCase().split(/[^a-z]+/).filter(Boolean).map(stem))
const labelOf = p => new Set(p.label.toLowerCase().split(/[^a-z]+/).filter(Boolean).map(stem))

/**
 * Handles "wheel diameter 60", "make it 10 mm wider", "walls thicker" with no AI at all.
 * Returns {key,value,say}, or null whenever any word is unexplained, two sliders fit, or the size is out of range.
 */
export function tryLocal(text, design) {
  if (typeof text !== 'string' || !design?.params?.length) return null
  const s = text.trim().toLowerCase().replace(/[.!]+$/, '').replace(/^((?:please |caddy )*(?:can|could|would) you [^?]*)\?$/, '$1')
  if (!s || s.length > 80 || /[,;?%\n/&+*]|-\s*\d|\d\s*-/.test(s)) return null
  const ts = s.replace(/[:=]/g, ' to ').match(/\d+(?:\.\d+)?|"|[a-z]+|[^\s]/g) || []
  let n = null, unit = null, dir = 0, dims = null, by = false, to = false, verb = false, comp = false; const names = []
  for (let i = 0; i < ts.length; i++) {
    const w = ts[i]
    if (/^\d/.test(w)) { if (n !== null || /[a-z]/.test(s[s.indexOf(w) - 1] || '')) return null; n = +w; if (UNITS[ts[i + 1]]) unit = UNITS[ts[++i]]; continue }
    if (DIMS[w]) { if (dims) return null; dims = DIMS[w][0]; if (DIMS[w][1]) { if (dir) return null; dir = DIMS[w][1]; comp = true } continue }
    if (UP.has(w) || DOWN.has(w)) { if (dir) return null; dir = UP.has(w) ? 1 : -1; verb = true; continue }
    if (w === 'by') by = true; if (w === 'to') to = true; if (['set', 'make', 'change', 'adjust'].includes(w)) verb = true
    if (!FILLER.has(w)) { if (!/^[a-z]+$/.test(w)) return null; names.push(stem(w)) }
  }
  if (!names.length && !dims?.length) return null
  const fits = design.params.filter(p => { const t = tokens(p); return names.every(w => t.has(w)) && (!dims?.length || dims.some(d => t.has(d) || (d === 'thickness' && t.has('thick')))) })
  const want = [...names, ...(dims?.length === 1 ? dims : [])], exact = fits.filter(p => { const l = labelOf(p); return l.size === new Set(want).size && want.every(w => l.has(w)) })
  const p = exact.length === 1 ? exact[0] : fits.length === 1 ? fits[0] : null; if (!p) return null
  if (unit && p.unit !== 'mm') return null
  // "wheel 60" alone is a guess. Say the whole name, a unit, or a verb.
  if (n !== null && !unit && !verb && !to && !dims && exact.length !== 1) return null
  let v
  const mm = n === null ? null : n * (unit || 1)
  if (dir && to) { if (mm === null || Math.sign(mm - p.value) !== dir) return null; v = mm }
  else if (dir) {
    if (mm === null) v = p.value + dir * Math.max(p.step, Math.round(Math.abs(p.value) * 0.1 / p.step) * p.step)
    else { if (!by && !comp) return null; v = p.value + dir * mm }
  } else { if (mm === null || by) return null; v = mm }
  v = +v.toFixed(4); if (v < p.min || v > p.max) return null
  if (p.unit === '' && Number.isInteger(p.step) && !Number.isInteger(v)) return null
  const u = p.unit ? ` ${p.unit}` : ''
  return { key: p.key, value: v, say: v === p.value ? `${p.label} is already ${v}${u}.` : `${p.label} is now ${v}${u}, ${v > p.value ? 'up' : 'down'} from ${p.value}${u}.` }
}

// ---------- the agent ----------
const plainStatus = err => /overlap|share space/i.test(err) ? 'Moving parts that bumped into each other' : /fillet|chamfer|radius/i.test(err) ? 'Fixing a rounded edge' : /\bcut|empty/i.test(err) ? 'Fixing a cut that failed' : /cut off|meta/i.test(err) ? 'Finishing an answer that got cut short' : 'Fixing a mistake in my drawing'

/**
 * createAgent({build, getDesign, memory, transport?}).
 * Events sent to onEvent: {type:'status',text} {type:'mood',name} {type:'say',text} {type:'look',part} {type:'ask',question,options}
 * {type:'remember',text} {type:'forget',text} {type:'design',design,report} {type:'parts',items,fallback} {type:'usage',usd,model}
 * build(design) resolves {ok:true,report:{clashes,warnings,checks,parts?:[names]}} or {ok:false,error}. With part names
 * (report.parts, or agent.out.parts set by the studio) steps that name a missing part are corrected.
 * {type:'error',code,message} and always last {type:'done',ok,stopped?,local?}.
 */
export function createAgent({ build, getDesign = () => null, memory = createMemory(), transport } = {}) {
  let ctl = null, history = []
  const note = (role, text) => { if (text) history = [...history, { role, text: text.slice(0, 400) }].slice(-6) }
  const usage = emit => u => { memory.addSpent?.(u.usd || 0); emit({ type: 'usage', usd: u.usd || 0, model: u.model }) }

  let shown = true // false while the studio's last build is a draft the person never got
  async function tryBuild(d) {
    let r; shown = false
    for (let i = 0; i < 4; i++) { // a slider dragged meanwhile can replace this build; that is not a mistake in the design
      try { r = await build(d) } catch (e) { r = { ok: false, error: e?.message || String(e) } }
      if (r?.ok || !(r?.old || r?.error === 'Superseded')) break
    }
    if (!r?.ok) return { error: r?.error || 'The design did not build.' }
    const c = r.report?.clashes || []
    if (c.length) return { error: `These parts overlap: ${c.slice(0, 8).map(q => `${q.a} and ${q.b} by ${q.mm3} mm3`).join('; ')}. No two parts may share space.` }
    return { report: r.report || { clashes: [], warnings: [], checks: [] } }
  }

  // Puts the person's own design back in the CAD engine, so exports and checks never use a failed draft.
  async function restore() { if (shown) return; shown = true; const d = getDesign(); if (d) try { await build(d) } catch { /* it built before */ } }

  async function shop(design, emit, signal) {
    if (!design?.bom?.length) { emit({ type: 'parts', items: [], fallback: true }); return true }
    emit({ type: 'status', text: 'Looking for real parts in shops' })
    try {
      const { items = [] } = await (transport || pick())({ task: 'parts', design: { name: design.name, bom: design.bom } }, { onUsage: usage(emit), signal })
      emit({ type: 'parts', items, fallback: !items.length }); return true
    } catch (e) {
      if (signal.aborted) throw e
      // The studio always has plain shop search links to fall back on.
      emit({ type: 'parts', items: [], fallback: true, reason: e.code })
      if (!['unsupported', 'web_search_unavailable'].includes(e.code)) { emit({ type: 'error', code: e.code || 'server', message: e.message }); return false }
      return true
    }
  }

  async function think({ text, images, persona, power }, emit, signal) {
    let base = getDesign()
    if (!images.length) {
      const l = tryLocal(text, base)
      if (l) {
        const next = { ...base, params: base.params.map(p => p.key === l.key ? { ...p, value: l.value } : p) }, b = await tryBuild(next)
        if (signal.aborted) throw 0
        if (!b.error) { shown = true; emit({ type: 'say', text: l.say }); emit({ type: 'design', design: next, report: b.report }); note('user', text); note('caddy', l.say); return { ok: true, local: true } }
      }
    }
    const first = base, past = history; let repair = null, wantParts = false, final = null, said = ''
    note('user', text)
    for (let attempt = 0; ; attempt++) {
      emit({ type: 'status', text: attempt ? plainStatus(repair.error) : 'Thinking' })
      let draft = attempt ? repair.design : null, touched = false, error = null
      const parser = createParser(e => {
        if (signal.aborted) return
        if (e.type === 'say') { said = e.text; emit(e) }
        else if (e.type === 'remember') { const f = memory.add(e.text); if (f) emit({ type: 'remember', text: f.text }) }
        else if (e.type === 'forget') { const f = memory.remove(e.text); if (f) emit({ type: 'forget', text: f.text }) }
        else if (e.type === 'findparts') wantParts = true
        else if (e.type === 'writing') { if (!attempt) emit({ type: 'status', text: e.what === 'design' ? 'Drawing the parts' : 'Making the change' }) }
        else if (e.type === 'design' || e.type === 'edit') {
          touched = true; if (error) return
          if (e.type === 'design') draft = { ...(e.meta || draft || {}), code: e.code }
          if (!e.complete) { error = e.badMeta ? 'The JSON in <meta> could not be read. Send it again as valid JSON.' : 'Your reply was cut off before it was finished. Send it again, shorter.'; return }
          if (e.type === 'design') { if (!e.meta) error = 'The design has no <meta>. Send name, params, bom, steps and use.'; return }
          if (!draft) { const now = getDesign(); base = now?.code === first?.code ? now : first; draft = base } // keeps slider moves made while Caddy was writing
          if (!draft?.code) { error = 'There is no design to edit yet. Send a full <design>.'; return }
          try { draft = applyEdit(draft, e) } catch (x) { error = x.message }
        } else {
          // The question also goes in the chat bubble, so it is never lost if the model put it only in <ask>.
          if (e.type === 'ask' && !said.includes(e.question)) emit({ type: 'say', text: said = said ? `${said}\n\n${e.question}` : e.question })
          emit(e)
        }
      })
      const r = await (transport || pick())({ text, images, persona, power, attempt, memory: memory.asContext?.() || '', history: past, design: base, repair }, { onText: d => parser.push(d), onUsage: usage(emit), signal })
      parser.end(); if (signal.aborted) throw 0
      if (!touched && !attempt) { if (r?.cut) { emit({ type: 'error', code: 'cut', message: 'That answer got too long and stopped early. Ask for a smaller step.' }); note('caddy', said); return { ok: false } } break }
      if (!touched) error = repair.error
      let clean = null
      if (!error) try { clean = validateDesign(draft) } catch (x) { error = x.message }
      if (clean) {
        emit({ type: 'status', text: 'Building it' })
        const b = await tryBuild(clean); if (signal.aborted) throw 0
        if (!b.error) { shown = true; final = validateDesign(clean, (b.report.parts || agent.out?.parts)?.map(p => p?.name ?? p)); emit({ type: 'design', design: final, report: b.report }); break }
        error = b.error
      }
      if (attempt >= REPAIRS) {
        note('caddy', 'I tried three times and could not get that to build.')
        emit({ type: 'mood', name: 'deflated' })
        emit({ type: 'error', code: 'build_failed', detail: error, message: `I tried three times and could not get this one to build${first ? ', so I left your design as it was' : ''}. Try a simpler version, or do it in smaller steps.` })
        return { ok: false }
      }
      repair = { design: clean || (draft?.code ? draft : null), error }
    }
    note('caddy', said)
    if (wantParts) return { ok: await shop(final || getDesign(), emit, signal) }
    return { ok: true }
  }

  async function job(onEvent, fn) {
    ctl?.abort(); const me = ctl = new AbortController(); let open = true
    const emit = e => { if (open && !me.signal.aborted) onEvent?.(e) }
    let end
    try { end = await fn(emit, me.signal) } catch (e) {
      if (me.signal.aborted) end = { ok: false, stopped: true }
      else { emit({ type: 'error', code: e?.code || 'server', message: e?.code ? e.message : 'Something went wrong. Try again.' }); if (!e?.code) console.error(e); end = { ok: false } }
    }
    if (me.signal.aborted) end = { ok: false, stopped: true }
    open = false; if (ctl === me) { await restore(); if (ctl === me) ctl = null }
    onEvent?.({ type: 'done', ...end }); return end
  }
  const agent = {
    send: ({ text = '', images = [], persona = memory.persona, power = memory.power } = {}, onEvent) => job(onEvent, (emit, signal) => think({ text: String(text).trim() || 'Make this.', images, persona, power }, emit, signal)),
    findParts: (design, onEvent) => job(onEvent, async (emit, signal) => ({ ok: await shop(design || getDesign(), emit, signal) })),
    stop() { ctl?.abort() },
    /** Forget this conversation (not the saved memory), for example when another design is opened. */
    reset() { history = [] },
    tryLocal,
    get busy() { return !!ctl },
  }
  return agent
}
