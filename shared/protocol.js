// Reads Caddy's tagged reply while it streams, and turns it into plain events and safe design objects.
export const MOODS = ['calm', 'warm', 'curious', 'unsure', 'delighted', 'startled', 'angry', 'deflated', 'docile', 'disdainful', 'neutral']
export const LIMITS = { code: 20000, params: 12, bom: 30, wiring: 40, steps: 24, use: 12, edits: 24 }

const TAGS = ['mood', 'say', 'design', 'edit', 'look', 'remember', 'forget', 'findparts', 'ask']
const OPEN = new RegExp(`<(${TAGS.join('|')})(?:\\s[^<>]*)?/?>`, 'i')
const ENDS = new RegExp(`</(?:replace|meta)\\s*>\\s*(?=${OPEN.source})`, 'i') // an edit that forgot </edit>
const find = (s, re, from = 0) => { const m = re.exec(s.slice(from)); return m ? { i: m.index + from, end: m.index + from + m[0].length, tag: m[1]?.toLowerCase(), self: m[0].endsWith('/>') } : null }

// How much of the end of `s` might be the start of one of our tags, so must not be shown yet.
function held(s) {
  const i = s.lastIndexOf('<'); if (i < 0) return 0
  const tail = s.slice(i).toLowerCase(); if (tail.includes('>')) return 0
  const may = TAGS.some(t => `<${t}`.startsWith(tail) || `</${t}`.startsWith(tail) || (tail.length < 60 && new RegExp(`^</?${t}[\\s/]`).test(tail)))
  return may ? s.length - i : 0
}
const tidy = s => s.replace(/```[a-z]*\n?/gi, '').replace(/<\/?[a-z]+\s*\/?>/gi, '').replace(/\n{3,}/g, '\n\n').trim()
const unfence = s => s.replace(/^\s*```[a-z]*[ \t]*\r?\n/i, '').replace(/\r?\n?[ \t]*```\s*$/, '')
const lines = s => s.replace(/^[ \t]*\r?\n/, '').replace(/\r?\n[ \t]*$/, '')
const plain = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')

/** JSON as models really write it: fences, trailing commas and raw line breaks are forgiven. Returns null if hopeless. */
export function looseJson(s) {
  s = unfence(String(s)).trim(); if (!s) return null
  const a = s.search(/[{[]/), b = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']')); if (a < 0 || b < a) return null
  s = s.slice(a, b + 1)
  // Rewrites only what sits outside or inside strings as needed, so text values are never altered.
  let fixed = '', str = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (str) { if (c === '\\') { fixed += c + (s[++i] ?? ''); continue } if (c === '"') str = false; fixed += c === '\n' ? '\\n' : c === '\r' ? '' : c === '\t' ? '\\t' : c; continue }
    if (c === '"') str = true
    if (c === ',' && /^\s*[}\]]/.test(s.slice(i + 1, i + 200))) continue
    fixed += c
  }
  for (const t of [s, fixed, plain(fixed)]) try { return JSON.parse(t) } catch { /* next */ }
  return null
}

function section(body, tag) {
  const a = find(body, new RegExp(`<(${tag})(?:\\s[^<>]*)?>`, 'i')); if (!a) return null
  const b = find(body, new RegExp(`</(${tag})\\s*>`, 'i'), a.end)
  return { text: body.slice(a.end, b ? b.i : body.length), closed: !!b, start: a.i, end: b ? b.end : body.length }
}
function readDesign(body, closed) {
  const code = section(body, 'code'), outside = code ? body.slice(0, code.start) + body.slice(code.end) : body, m = section(outside, 'meta')
  const meta = m ? looseJson(m.text) : null
  // A missing </code> before </design> is fine; a reply that simply stops is not.
  return { type: 'design', meta, code: code ? plain(lines(unfence(code.text))) : '', complete: !!code && (code.closed || closed) && !(m && !meta), badMeta: !!m && !meta }
}
function readEdit(body, closed) {
  const edits = [], re = /<find>([\s\S]*?)<\/find>\s*<replace>([\s\S]*?)(<\/replace>|(?=<find>|<meta>)|$)/gi
  let m, cut = false, rest = body
  while ((m = re.exec(body)) && edits.length < LIMITS.edits) {
    if (m[3] !== '</replace>' && m.index + m[0].length === body.length && !closed) cut = true
    edits.push({ find: plain(lines(unfence(m[1]))), replace: plain(lines(unfence(m[2]))) }); rest = rest.replace(m[0], () => '')
  }
  if (/<find>/i.test(rest)) cut = true
  const s = section(rest, 'meta'), meta = s ? looseJson(s.text) : null
  return { type: 'edit', edits, meta, complete: !cut && !(s && !meta) && (closed || !s || s.closed), badMeta: !!s && !meta }
}

/**
 * createParser(onEvent) -> {push(chunk), end()}. Events, in reply order:
 *  {type:'mood',name} {type:'say',text} (whole text so far, repeats) {type:'writing',what:'design'|'edit'} (block started)
 *  {type:'design',meta,code,complete,badMeta} {type:'edit',edits,meta,complete,badMeta} {type:'look',part}
 *  {type:'remember',text} {type:'forget',text} {type:'findparts'} {type:'ask',question,options}
 */
export function createParser(onEvent) {
  let buf = '', open = null, stray = '', spoke = false, said = '', before = '', done = false
  const say = t => { t = before + (before && t ? '\n\n' : '') + t; if (t && t !== said) { said = t; spoke = true; onEvent({ type: 'say', text: t }) } }
  const clean = s => tidy(plain(s))

  function finish(tag, body, closed) {
    const t = clean(body)
    if (tag === 'say') { say(t); before = said }
    else if (tag === 'mood') { const n = t.toLowerCase().match(/[a-z]+/)?.[0]; if (MOODS.includes(n)) onEvent({ type: 'mood', name: n }) }
    else if (tag === 'design') onEvent(readDesign(body, closed))
    else if (tag === 'edit') onEvent(readEdit(body, closed))
    else if (tag === 'look') { if (t) onEvent({ type: 'look', part: t.slice(0, 60) }) }
    else if (tag === 'remember' || tag === 'forget') { if (t) onEvent({ type: tag, text: t.slice(0, 200) }) }
    else if (tag === 'ask') {
      const options = [...body.matchAll(/<option>([\s\S]*?)(?:<\/option>|(?=<option>)|$)/gi)].map(m => clean(m[1]).slice(0, 80)).filter(Boolean).slice(0, 4)
      const question = clean(body.split(/<option>/i)[0]).slice(0, 300); if (question) onEvent({ type: 'ask', question, options })
    }
  }

  // Where the open block ends. Blocks that forgot their closing tag end where the next block begins.
  function close(tag) {
    const c = find(buf, new RegExp(`</(${tag})\\s*>`, 'i')); let n = null
    if (tag !== 'design' && tag !== 'edit') n = find(buf, OPEN)
    else {
      const k = tag === 'design' ? find(buf, /<\/code\s*>/i) : find(buf, ENDS)
      if (k && tag === 'edit') n = find(buf, OPEN, k.i)
      else if (k) { const o = find(buf, OPEN, k.end); if (o && /^\s*(<meta>[\s\S]*<\/meta>)?\s*(```)?\s*$/i.test(buf.slice(k.end, o.i))) n = o }
    }
    if (c && (!n || c.i < n.i)) return { body: buf.slice(0, c.i), rest: buf.slice(c.end), closed: true }
    return n ? { body: buf.slice(0, n.i), rest: buf.slice(n.i), closed: true } : null
  }

  function pump() {
    for (;;) {
      if (!open) {
        const o = find(buf, OPEN)
        if (!o) { const keep = held(buf), cut = buf.length - keep; stray += buf.slice(0, cut); buf = buf.slice(cut); return }
        stray += buf.slice(0, o.i); buf = buf.slice(o.end)
        if (o.tag === 'findparts') { buf = buf.replace(/^\s*<\/findparts>/i, ''); onEvent({ type: 'findparts' }); continue }
        if (o.self) continue
        open = o.tag; if (open === 'design' || open === 'edit') onEvent({ type: 'writing', what: open })
      }
      const c = close(open)
      if (!c) { if (open === 'say') say(clean(buf.slice(0, buf.length - held(buf)))); return }
      const tag = open; open = null; buf = c.rest; finish(tag, c.body, c.closed)
    }
  }
  return {
    push(chunk) { if (!done && chunk) { buf += chunk; pump() } },
    end() {
      if (done) return; done = true
      if (open) { const tag = open; open = null; finish(tag, buf.slice(0, buf.length - held(buf)), false) } else stray += buf
      buf = ''
      // A model that forgot the tags still gets heard.
      if (!spoke) { const t = clean(stray); if (/[a-z0-9]/i.test(t)) say(t.slice(0, 2000)) }
    },
  }
}

const count = (s, f) => { let n = 0, i = -1; while ((i = s.indexOf(f, i + 1)) >= 0) n++; return n }
const quote = s => { s = s.trim().replace(/\s+/g, ' '); return `"${s.length > 80 ? s.slice(0, 80) + '...' : s}"` }

/** Returns a new design with the edit applied. Throws a clear Error (written for the model to act on) and changes nothing if it can't. */
export function applyEdit(design, edit) {
  let code = design.code
  for (const { find: f, replace } of edit.edits || []) {
    if (!f.trim()) throw Error('An edit has an empty <find>. Copy the exact text to replace.')
    let n = count(code, f), at = code.indexOf(f), len = f.length
    if (!n) { // same text, different spacing
      const re = new RegExp(f.trim().split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'g'), all = [...code.matchAll(re)]
      n = all.length; if (n) { at = all[0].index; len = all[0][0].length }
    }
    if (!n) throw Error(`The text to find is not in the current code: ${quote(f)}`)
    if (n > 1) throw Error(`The text to find appears ${n} times, include more of the line: ${quote(f)}`)
    code = code.slice(0, at) + replace + code.slice(at + len)
  }
  const out = { ...design, code }, m = edit.meta && typeof edit.meta === 'object' && !Array.isArray(edit.meta) ? edit.meta : {}
  for (const k of ['name', 'blurb', 'bom', 'wiring', 'steps', 'use', 'learn']) if (m[k] !== undefined) out[k] = m[k]
  if (Array.isArray(m.params)) {
    out.params = (design.params || []).map(p => ({ ...p }))
    for (const p of m.params) if (p?.key) {
      const i = out.params.findIndex(q => q.key === p.key)
      if (p.remove) { if (i >= 0) out.params.splice(i, 1) } else if (i >= 0) out.params[i] = { ...out.params[i], ...p }; else out.params.push(p)
    }
  }
  return out
}

const str = (v, n) => typeof v === 'string' || typeof v === 'number' ? String(v).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, n) : ''
const list = (v, n) => Array.isArray(v) ? v.slice(0, n) : []
const RESERVED = new Set('k p box cyl tube cone ball poly spin slot screw gear times join Math return const let var for if else while do new this function class delete typeof in of null true false undefined NaN Infinity eval arguments __proto__ constructor prototype'.split(' '))
// Design code only needs maths and shapes. This catches the obvious ways out; it is a second lock, not a sandbox:
// the real one is that code runs in a worker with no page access and a strict content security policy.
const BANNED = /\b(?:fetch|importScripts|XMLHttpRequest|WebSocket|EventSource|indexedDB|postMessage|eval|Function|globalThis|constructor|__proto__)\b|\bimport\s*[(.]|\bself\s*[.[]/, SNEAKY = /\[\s*['"`](?:constructor|__proto__)/
const bare = c => c.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, m => m[0] === '/' ? ' ' : '""') // drops comments and quoted names

function param(q, seen) {
  const key = str(q?.key, 32); if (!/^[A-Za-z_$][\w$]*$/.test(key) || RESERVED.has(key) || seen.has(key)) return null
  const n = v => v === null || v === '' || typeof v === 'boolean' ? NaN : Number(v)
  let value = n(q.value), min = n(q.min), max = n(q.max), step = n(q.step)
  if (!Number.isFinite(value)) { if (!Number.isFinite(min) || !Number.isFinite(max)) return null; value = (min + max) / 2 }
  if (!Number.isFinite(min)) min = value > 0 ? value / 2 : value - 10
  if (!Number.isFinite(max)) max = value > 0 ? value * 2 : value + 10
  if (min > max) [min, max] = [max, min]
  if (min === max) max = min + Math.max(1, Math.abs(min))
  min = Math.max(min, -2000); max = Math.min(max, 2000); if (min >= max) return null
  if (!(step > 0) || step > max - min) step = max - min > 20 ? 1 : max - min > 2 ? 0.1 : 0.01
  seen.add(key)
  const r = v => +v.toFixed(4)
  return { key, label: str(q.label, 40) || key, value: r(Math.min(max, Math.max(min, value))), min: r(min), max: r(max), step: r(step), unit: str(q.unit, 8) }
}

/**
 * Returns a clean copy: repaired params, bounded sizes, only known fields. Throws if there is no usable code.
 * Pass partNames (from a successful build) to also drop unknown names from steps and use.
 */
export function validateDesign(d, partNames) {
  if (!d || typeof d !== 'object') throw Error('There is no design.')
  const code = typeof d.code === 'string' ? d.code.trim() : ''
  if (!code) throw Error('The design has no code.')
  if (code.length > LIMITS.code) throw Error(`The code is ${code.length} characters long, the limit is ${LIMITS.code}. Use loops and helpers.`)
  if (!/\breturn\b/.test(code)) throw Error('The code must return a list of parts: return [{name, shape}]')
  const bad = bare(code).match(BANNED) || code.match(SNEAKY); if (bad) throw Error(`The code may only use Math and the shape helpers, but it uses ${bad[0].trim()}`)
  const known = partNames && new Set(partNames), names = v => [...new Set(list(Array.isArray(v) ? v : v ? [v] : [], 40).map(x => str(x, 60)).filter(x => x && (!known || known.has(x))))]
  const seen = new Set(), name = str(d.name, 60) || 'Untitled'
  const out = {
    id: str(d.id, 60) || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'design', name, blurb: str(d.blurb, 160), code,
    params: list(d.params, 60).map(p => param(p, seen)).filter(Boolean).slice(0, LIMITS.params),
    bom: list(d.bom, LIMITS.bom).map(b => ({ name: str(b?.name, 80), qty: Math.min(999, Math.max(1, Math.round(Number(b?.qty)) || 1)), spec: str(b?.spec, 200), search: (str(b?.search, 100) || str(b?.name, 100)).replace(/https?:\S+/g, '').trim() })).filter(b => b.name),
    wiring: list(d.wiring, LIMITS.wiring).filter(w => Array.isArray(w) && w.length >= 2).map(w => [str(w[0], 60), str(w[1], 60), str(w[2], 20) || 'grey']).filter(w => w[0] && w[1]),
    steps: [], use: [],
  }
  const added = new Set() // each part goes on once
  for (const s of list(d.steps, LIMITS.steps)) {
    const all = names(s?.add), add = all.filter(n => !added.has(n)), text = str(s?.text, 400); add.forEach(n => added.add(n))
    if (text && (all.length || !list(s?.add, 1).length)) out.steps.push({ add, text })
  }
  // A step list that forgets a part would leave the finished model incomplete.
  if (known && out.steps.length) { const miss = partNames.filter(n => !added.has(n)); if (miss.length) out.steps.push({ add: miss, text: `Fit the ${miss.map(m => m.charAt(0).toLowerCase() + m.slice(1)).join(', ')}.` }) }
  for (const u of list(d.use, LIMITS.use)) { const text = str(u?.text, 400); if (!text) continue; const o = { text }, look = names(u.look); if (u.moving === true) o.moving = true; if (look.length) o.look = look; out.use.push(o) }
  const learn = cleanLearn(d.learn, partNames, seen); if (learn.length) out.learn = learn
  return out
}

/** Lesson hints (see src/learn/lessons.js): topic names, or {topic, parts, span, thick, width, load}. Unknown topics, parts and sizes are dropped. */
export const LEARN = ['gears', 'torque', 'geneva', 'grip', 'parallel', 'wheel', 'steering', 'sonar', 'screw', 'bending', 'crank', 'clearance', 'tipping', 'battery', 'servo', 'bus', 'stiffness', 'layers', 'print']
export function cleanLearn(learn, partNames, keys = new Set()) {
  const had = new Set(), size = v => typeof v === 'string' && keys.has(v) ? v : typeof v === 'number' && v >= .1 && v <= 2000 ? v : null
  return list(learn, 12).map(q => {
    const topic = str(typeof q === 'string' ? q : q?.topic, 20).toLowerCase(); if (!LEARN.includes(topic) || had.has(topic)) return null; had.add(topic)
    const o = { topic }, parts = list(q?.parts, 4).map(p => str(p, 60)).filter(p => p && (!partNames || [...partNames].includes(p))); if (parts.length) o.parts = parts
    for (const k of ['span', 'thick', 'width']) { const v = size(q?.[k]); if (v !== null) o[k] = v }
    const load = Number(q?.load); if (load >= 1 && load <= 5000) o.load = load
    return Object.keys(o).length > 1 ? o : topic
  }).filter(Boolean).slice(0, 5)
}

/** How a design behaves in the physics view (see src/sim/physics.js). Returns only known fields with sane values, or null. */
export function cleanSim(sim, partNames) {
  if (!sim || typeof sim !== 'object' || Array.isArray(sim)) return null
  const known = partNames && new Set(partNames), out = {}, n = (v, lo, hi) => (typeof v === 'number' || typeof v === 'string') && v !== '' && Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : null
  const part = v => { const s = str(v, 60); return s && (!known || known.has(s)) ? s : null }, color = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : null
  const put = (o, k, v) => { if (v !== null && v !== undefined && v !== '') o[k] = v; return o }
  if (['free', 'table', 'desk'].includes(sim.mount)) out.mount = sim.mount
  if (['stick', 'none'].includes(sim.drive)) out.drive = sim.drive
  put(out, 'rpm', n(sim.rpm, 1, 20000)); put(out, 'lift', n(sim.lift, 0, 500))
  if (sim.desk && typeof sim.desk === 'object') { const top = n(sim.desk.top, -2000, 2000), thick = n(sim.desk.thick, 3, 200), edge = n(sim.desk.edge, -2000, 2000); if (top !== null && thick !== null && edge !== null) out.desk = { top, thick, edge } }
  if (out.mount === 'desk' && !out.desk) delete out.mount
  const controls = list(sim.controls, 8).map(c => part(c?.part) && put(put(put({ part: part(c.part) }, 'label', str(c.label, 24)), 'flip', c.flip === true || null), 'force', n(c.force, .1, 500))).filter(Boolean); if (controls.length) out.controls = controls
  const snap = list(sim.snap, 12).map(c => part(c?.part) && put({ part: part(c.part) }, 'force', n(c.force, .5, 200))).filter(Boolean); if (snap.length) out.snap = snap
  const props = list(sim.props, 12).map(p => {
    if (!p || !['block', 'ball', 'ramp'].includes(p.kind)) return null
    const size = p.kind === 'ball' ? n(p.size, 1, 500) : Array.isArray(p.size) && p.size.length === 3 ? p.size.map(v => n(v, 1, 1000)) : null, at = Array.isArray(p.at) && p.at.length === 3 ? p.at.map(v => n(v, -2000, 2000)) : null
    if (size === null || (Array.isArray(size) && size.includes(null)) || (p.at !== undefined && (!at || at.includes(null)))) return null
    return put(put(put({ kind: p.kind, size }, 'at', at), 'fixed', p.fixed === true || null), 'color', color(p.color))
  }).filter(Boolean); if (props.length) out.props = props
  return Object.keys(out).length ? out : null
}

// Real product pages only: every link must be one the search tool itself returned.
const canon = u => { try { const x = new URL(u); if (x.protocol !== 'https:' || x.username || x.password) return null; x.hash = ''; return x.href } catch { return null } }
export function keepReal(items, sources) {
  const real = new Map(); for (const s of sources) { const c = canon(s.url); if (c) real.set(c, s) }
  const seen = new Set(), out = [], s = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : ''
  for (const i of Array.isArray(items) ? items : []) {
    const url = canon(i?.url); if (!url || !real.has(url) || seen.has(url) || !s(i.name, 80)) continue
    seen.add(url); out.push({ name: s(i.name, 80), title: s(real.get(url).title, 160) || s(i.title, 160) || s(i.name, 80), url, shop: new URL(url).hostname.replace(/^www\./, ''), note: s(i.note, 160) })
  }
  return out.slice(0, 24)
}
