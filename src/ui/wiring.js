// Wiring diagrams: blocks with named pins, wires in a channel between them, and honest checks on what is connected.
// design.wiring is [[from, to, colour]] in plain words, such as ['Battery +', 'XIAO BAT+ and driver VM', 'red'].
const NS = 'http://www.w3.org/2000/svg'

// ---------- what we know about common parts ----------
// need: supply range in volts on its power pin. logic: volts on its signal pins. out5: its signal comes back at supply voltage.
const KNOWN = [
  { re: /xiao|esp32|esp8266|nodemcu|wemos/i, kind: 'board', logic: 3.3 }, { re: /\bpico\b|rp2040|rp2350/i, kind: 'board', logic: 3.3 }, { re: /raspberry|\bpi (zero|[2345])/i, kind: 'board', logic: 3.3 }, { re: /arduino|\buno\b|\bnano\b|\bmega ?2560/i, kind: 'board', logic: 5 }, { re: /micro ?bit/i, kind: 'board', logic: 3.3 },
  { re: /hc-?sr04(?!p)/i, kind: 'sensor', need: [4.5, 5.5], echo: true }, { re: /rcwl-?1601|sr04p/i, kind: 'sensor', need: [3, 5.5], echo: true }, { re: /bme ?280|bmp ?280|bme ?680/i, kind: 'sensor', need: [3, 3.6], needText: '3.3 V, unless your breakout says 5 V is fine' }, { re: /dht ?22|dht ?11/i, kind: 'sensor', need: [3, 5.5] }, { re: /mpu-?6050/i, kind: 'sensor', need: [3, 5.5] },
  { re: /drv8833/i, kind: 'driver', motor: [2.7, 10.8] }, { re: /tb6612/i, kind: 'driver', motor: [2.5, 13.5], need: [2.7, 5.5] }, { re: /l298/i, kind: 'driver', motor: [5, 35] }, { re: /driver/i, kind: 'driver' },
  { re: /sg90|mg90|mg996|servo/i, kind: 'servo', need: [4.8, 6] }, { re: /motor|pump|\bfan\b/i, kind: 'motor' }, { re: /li-?po|lipo|li-?ion|18650|batter/i, kind: 'power' }, { re: /supply|adapter|\bcell\b/i, kind: 'power' }, { re: /sensor|sonar|ultrason/i, kind: 'sensor' }, { re: /\bled\b|neopixel|ws2812/i, kind: 'light' }, { re: /switch|button/i, kind: 'switch' }, { re: /oled|lcd|display|screen/i, kind: 'screen' },
]
const PIN = /^(?:[+-]|\d+v\d*|3v3|vcc|vdd|vin|vm|vmot|vbus|vusb|v\+|v-|gnd|ground|bat\s?[+-]|out\s?[+-]|in\s?[+-]|(?:gpio|io|pin|d|a)\s?\d+|sda|scl|mosi|miso|sck|cs|ss|tx\d?|rx\d?|trig|echo|en|stby|slp|sleep|eep|[ab]?in\d|[ab]o\d|[ab]?out\d?|sig|signal|data|din|dout|pwm[ab]?|red|black|brown|orange|yellow|white|signal wire)$/i
const isPlus = p => /^(\+|v\+|bat\s?\+|out\s?\+|in\s?\+|vcc|vdd|vin|vm|vmot|vbus|vusb|3v3|3\.3v|5v|red)$/i.test(p), isMinus = p => /^(-|v-|bat\s?-|out\s?-|in\s?-|gnd|ground|black|brown)$/i.test(p)
const cap = s => s.charAt(0).toUpperCase() + s.slice(1), words = s => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean)
const key = s => words(s).join(' ')

// 'XIAO BAT+ and driver VM' -> [{comp:'XIAO', pin:'BAT+'}, {comp:'driver', pin:'VM'}]
function ends(text) {
  const out = []; let note = ''
  const t = String(text).replace(/\(([^)]*)\)/g, (_, a) => { note = a; return ' ' }).replace(/[\u2212\u2013]/g, '-').replace(/\s+/g, ' ').trim()
  for (const piece of t.split(/\s+(?:and|&)\s+|\s*;\s*/i)) {
    const list = piece.split(/\s*,\s*|\s*\/\s*/).filter(Boolean); let comp = null; const pins = []
    list.forEach((q, i) => {
      const w = q.split(' '); let cut = w.length // the pin is the longest run of words at the end that reads like one
      for (const n of [2, 1]) if (w.length >= n && PIN.test(w.slice(-n).join(' '))) { cut = w.length - n; break }
      const pin = w.slice(cut).join(' '), name = w.slice(0, cut).join(' '); if (name) { if (comp && i) out.push({ comp, pin: pins.splice(0).join(', ') }); comp = name } if (pin) pins.push(pin)
    })
    comp ??= out.at(-1)?.comp ?? cap(piece); out.push({ comp, pin: pins.join(', ') })
  }
  return { list: out, note }
}
function lookUp(name, bom) { // which bought part this short name means
  const w = words(name).filter(q => !/^(left|right|front|rear|back|top|bottom|the|v|\d)$/.test(q)); let best = null, score = 0
  for (const b of bom) { const t = words(b.name), s = w.reduce((n, q) => n + (t.includes(q) ? 2 : t.some(o => o.length > 3 && (o.startsWith(q) || q.startsWith(o))) ? 1 : /^batter/.test(q) && /lipo|li po|18650|batter|cell/i.test(b.name) ? 1.5 : 0), 0); if (/driver|controller|shield/i.test(b.name) && !/driver|controller|shield/i.test(name) && !w.some(q => q.length > 3 && !/motor|servo/.test(q) && t.includes(q))) continue; if (s > score && !(/lead|wire|plug|socket|screw/i.test(b.name) && !/lead|wire|plug|socket/i.test(name))) { score = s; best = b } }
  return best
}
/** The wiring as data: {comps:[{name,part,kind,pins:[...]}], wires:[{i,from,to:[...],colour,ends:[{comp,pin}]}]} */
export function readWiring(design) {
  const comps = [], bom = design.bom || [], byKey = new Map(), find = name => { const k = key(name); if (byKey.has(k)) return byKey.get(k); const part = lookUp(name, bom), info = KNOWN.find(q => q.re.test(part?.name || '')) || KNOWN.find(q => q.re.test(name)) || {}, c = { name: cap(name), part: part?.name || null, spec: part?.spec || '', ...info, re: undefined, kind: info.kind || 'part', pins: [] }; comps.push(c); byKey.set(k, c); return c }
  const pinOf = (c, name) => { let p = c.pins.find(q => q.name.toLowerCase() === name.toLowerCase()); if (!p) c.pins.push(p = { name, wires: [], comp: c }); return p }
  const wires = (design.wiring || []).filter(w => Array.isArray(w) && w[0] && w[1]).map(([a, b, colour], i) => { const A = ends(a), B = ends(b), all = [...A.list, ...B.list].map(e => ({ comp: find(e.comp), pin: pinOf(find(e.comp), e.pin) })); all.forEach(e => { if (!e.pin.wires.includes(i)) e.pin.wires.push(i) }); return { i, from: String(a), to: String(b), colour: String(colour || 'grey').toLowerCase(), note: A.note || B.note, ends: all, first: A.list.length } })
  return { comps, wires }
}

// ---------- checks ----------
const LION = [3, 4.2]
function volts(c, pin) { // what a pin gives out, as [low, high], if we can tell
  const p = pin.name, m = /^(\d+(?:\.\d+)?)\s?v$/i.exec(p) || /^(\d)v(\d)$/i.exec(p); if (m) { const v = m[2] ? +`${m[1]}.${m[2]}` : +m[1]; return [v, v] }
  if (c.kind !== 'power') return /^(vbus|vusb)$/i.test(p) ? [5, 5] : null
  if (!isPlus(p)) return null; const t = c.name + ' ' + (c.part || '') + ' ' + c.spec; if (/li-?po|li-?ion|18650|3\.7 ?v/i.test(t)) return LION; const v = /(\d+(?:\.\d+)?)\s?v\b/i.exec(t); return v ? [+v[1], +v[1]] : null
}
const say = v => v[0] === v[1] ? `${v[0]} V` : `${v[0]} to ${v[1]} V`
/** Simple checks on the wiring list. Same shape as print checks: [{level:'ok'|'warn'|'bad', title, detail, wires:[index]}]. */
export function checkWiring(design) {
  const { comps, wires } = readWiring(design), items = [], add = (level, title, detail, w = []) => items.push({ level, title, detail, wires: w }); if (!wires.length) return []
  const name = c => c.name, electronic = c => c.pins.some(p => p.name) && c.kind !== 'motor' && c.kind !== 'switch', shorts = new Set()
  for (const w of wires) {
    const plus = w.ends.filter(e => isPlus(e.pin.name)), minus = w.ends.filter(e => isMinus(e.pin.name))
    if (plus.length && minus.length) { shorts.add(w.i); add('bad', 'Plus is joined to minus', `This wire runs from ${w.from} to ${w.to}. Joining plus and minus is a short circuit. It can overheat a battery or kill a board.`, [w.i]) }
    else {
      const lone = w.ends.filter(e => !e.pin.name && ['power', 'sensor', 'board', 'servo', 'driver'].includes(e.comp.kind))
      if (lone.length && (plus.length || minus.length)) add('warn', `Which pin on the ${name(lone[0].comp)}?`, `${plus.length ? 'A plus' : 'A ground'} wire goes to the ${name(lone[0].comp)} but no pin is named, so it is easy to connect it backwards.`, [w.i])
      if (plus.length && /^(black|brown)$/.test(w.colour)) add('warn', 'Black wire on plus', `${w.from} to ${w.to} is a plus wire drawn in ${w.colour}. Most people read that colour as ground.`, [w.i]); if (minus.length && w.colour === 'red') add('warn', 'Red wire on ground', `${w.from} to ${w.to} is a ground wire drawn in red. Most people read red as plus.`, [w.i])
    }
  }
  // Voltages: who gives, who takes. Wires that share a pin are one connection.
  const nets = [], par = wires.map((_, i) => i), root = i => par[i] === i ? i : par[i] = root(par[i]); for (const c of comps) for (const p of c.pins) if (p.name) p.wires.slice(1).forEach(i => { par[root(i)] = root(p.wires[0]) })
  for (const w of wires) if (!shorts.has(w.i)) { const r = root(w.i); (nets[r] ??= { wires: [], pins: new Set() }).wires.push(w.i); w.ends.forEach(e => nets[r].pins.add(e.pin)) }
  let matched = 0; const supply = new Map()
  for (const n of nets.filter(Boolean)) {
    const pins = [...n.pins], src = pins.map(p => ({ p, v: volts(p.comp, p) })).filter(q => q.v)
    for (const a of src) for (const b of src) if (a !== b && a.p.comp !== b.p.comp && a.v[0] > b.v[1] + 0.3 && b.p.comp.kind === 'board' && /^3v3|^3\.3v/i.test(b.p.name)) add('bad', `${say(a.v)} into a 3.3 V pin`, `The ${name(a.p.comp)} would push ${say(a.v)} into ${name(b.p.comp)} ${b.p.name}, which is made for 3.3 V.`, n.wires)
    const from = src.sort((a, b) => b.v[1] - a.v[1])[0]; if (!from) continue
    for (const p of pins) { const c = p.comp; if (p === from.p || c === from.p.comp || !isPlus(p.name)) continue; const range = c.kind === 'driver' && /^(vm|vmot|vin)$/i.test(p.name) ? c.motor : c.need; supply.set(c, from.v); if (!range) continue
      if (from.v[1] > range[1] + 0.05) add('bad', `Too much voltage for the ${name(c)}`, `It gets ${say(from.v)} from ${name(from.p.comp)} ${from.p.name}, and it is made for ${c.needText || say(range)}.`, n.wires)
      else if (from.v[1] < range[0] - 0.05) add('bad', `Too little voltage for the ${name(c)}`, `It gets ${say(from.v)} from ${name(from.p.comp)} ${from.p.name}, and it needs ${say(range)}.`, n.wires)
      else if (from.v[0] < range[0] - 0.05) { matched++; add('warn', `The ${name(c)} may stop as the battery runs down`, `It needs at least ${range[0]} V and the battery falls to about ${from.v[0]} V when empty.`, n.wires) } else matched++ }
  }
  // Signals that come back too strong, and motors on logic pins
  for (const w of wires) for (const e of w.ends) for (const o of w.ends) if (e !== o && o.comp.kind === 'board') {
    const pin = o.pin.name, gpio = pin && !isPlus(pin) && !isMinus(pin), v = supply.get(e.comp)
    if (gpio && e.comp.kind === 'motor') add('bad', `The ${name(e.comp)} is wired straight to a logic pin`, `A pin like ${pin} can feed a small light, not a motor. Put a motor driver or a transistor in between.`, [w.i])
    if (gpio && o.comp.logic === 3.3 && e.comp.kind === 'sensor' && v && v[1] > 3.9 && (e.comp.echo ? /echo/i.test(e.pin.name) : /^(out\d?|dout|sig|signal|echo)$/i.test(e.pin.name))) add('bad', `${say(v)} signal into a 3.3 V pin`, `The ${name(e.comp)} runs on ${say(v)}, so its ${e.pin.name} pin sends that back to ${name(o.comp)} ${pin}, which is made for 3.3 V. Use two resistors as a divider, or a 3.3 V version of the part.`, [w.i])
  }
  // One shared ground
  const group = new Map(comps.map(c => [c, c])), top = c => { while (group.get(c) !== c) c = group.get(c); return c }, grounded = new Set()
  for (const w of wires) { const g = w.ends.filter(e => isMinus(e.pin.name)); if (shorts.has(w.i)) continue; g.forEach(e => { grounded.add(e.comp); group.set(top(e.comp), top(g[0].comp)) }) }
  const need = comps.filter(electronic), miss = need.filter(c => !grounded.has(c)), sets = new Set(need.filter(c => grounded.has(c)).map(top))
  if (miss.length) add('bad', `No ground wire on the ${miss.map(name).join(' and the ')}`, 'Current needs a way back. Every part has to join the same ground, or it will not work or will act strangely.', [])
  else if (sets.size > 1) add('bad', 'The grounds are not joined', `${[...sets].map(s => need.filter(c => top(c) === s).map(name).join(' and ')).join(', separately from ')}. Join them with one ground wire, or signals between them have nothing to compare with.`, [])
  else if (need.length > 1) add('ok', 'Everything shares one ground', 'Every part has a ground wire and they all meet.')
  // A signal pin used by two wires
  let twice = false; for (const c of comps) for (const p of c.pins) if (p.name && p.wires.length > 1 && !isPlus(p.name) && !isMinus(p.name) && !/^(sda|scl|mosi|miso|sck)$/i.test(p.name) && !(c.kind === 'board' && c.pins.some(q => q === p) && p.wires.every(i => wires[i].ends.some(e => /^(sda|scl|mosi|miso|sck)$/i.test(e.pin.name))))) { twice = true; add('warn', `${name(c)} ${p.name} is used twice`, `Wires ${p.wires.map(i => i + 1).join(' and ')} both use this pin. Unless you mean to join them, one belongs on another pin.`, [...p.wires]) }
  if (!twice) add('ok', 'No signal pin is used twice', 'Each signal wire has a pin to itself.')
  const bad = items.some(i => i.level === 'bad' && /voltage|3\.3 V/.test(i.title)); if (!bad && matched) add('ok', 'The voltages match', `Checked for ${matched} power connection${matched > 1 ? 's' : ''} between parts we know.`)
  const odd = comps.filter(c => c.kind === 'part').map(name); if (odd.length) add('warn', `Check the ${odd.join(' and the ')} yourself`, 'We do not have voltage figures for it. Look at the label or the shop page.', [])
  const rank = { bad: 0, warn: 1, ok: 2 }; return items.sort((a, b) => rank[a.level] - rank[b.level])
}

// ---------- the diagram ----------
const HUE = { red: '#ff4d5e', black: '#0a1330', brown: '#8a5a3a', orange: '#ff8a1f', yellow: '#ffd21f', green: '#2fd07f', blue: '#4aa8ff', purple: '#b07cff', violet: '#b07cff', white: '#ffffff', grey: '#a9b4d6', gray: '#a9b4d6', pink: '#ff8fc7' }
const hue = c => HUE[c] || (/^#[0-9a-f]{3,8}$/i.test(c) ? c : HUE.grey)
const GLYPH = { board: 'M4 7h16v10H4zM8 7V4M12 7V4M16 7V4M8 20v-3M12 20v-3M16 20v-3', power: 'M3 8h15v8H3zM18 10.5h3v3h-3M7 10v4M5 12h4M13 12h3', motor: 'M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM9 15V9l3 4 3-4v6', servo: 'M4 9h11v9H4zM15 6a3 3 0 1 0-6 0M12 6h9', driver: 'M5 6h14v12H5zM9 10h3l-1 4h4', sensor: 'M7 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zM17 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8z', light: 'M8 13a4 4 0 1 1 8 0v3H8zM10 19v-3M14 19v-3', switch: 'M4 14h4l8-6M16 14h4', screen: 'M4 6h16v11H4zM8 10h8M8 13h5', part: 'M5 6h14v12H5z' }
const el = (tag, at = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) if (v != null) e.setAttribute(k, v); e.append(...kids.filter(k => k != null)); return e }
const wide = (s, size) => [...s].reduce((n, c) => n + (/[iljtf.,'|! ]/.test(c) ? 0.3 : /[A-Zmw+0-9]/.test(c) ? 0.66 : 0.54), 0) * size
const wrap = (s, size, max) => { const out = ['']; for (const w of String(s).split(' ')) { const t = out.at(-1) ? out.at(-1) + ' ' + w : w; if (wide(t, size) <= max || !out.at(-1)) out[out.length - 1] = t; else out.push(w) } return out.slice(0, 2) }

// Two columns with all pins facing a channel in the middle. Tries every split and keeps the one with the fewest crossings.
function arrange(comps, wires) {
  const n = comps.length, hub = comps.reduce((a, c) => c.pins.length > a.pins.length ? c : a, comps[0]), at = new Map(comps.map((c, i) => [c, i])); let best = null
  const pairs = wires.flatMap(w => w.ends.slice(1).map(e => [w.ends[0], e]))
  const score = (cols) => {
    const y = new Map(); cols.forEach((col, k) => { let q = k * 0.5; for (const c of col) { q += 2.2; for (const p of c.pins) y.set(p, q++); q += 0.6 } }); const side = new Map(cols.flatMap((col, k) => col.map(c => [c, k])))
    let s = 0; const L = pairs.map(([a, b]) => [side.get(a.comp), y.get(a.pin), side.get(b.comp), y.get(b.pin)])
    for (const [a, p, b, q] of L) s += Math.abs(p - q) * 0.5 + (a === b ? 5 : 0)
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const [a, p, b, q] = L[i], [c, r, d, t] = L[j]; if (a !== b && c !== d) { const [l1, r1] = a === 0 ? [p, q] : [q, p], [l2, r2] = c === 0 ? [r, t] : [t, r]; if ((l1 - l2) * (r1 - r2) < 0) s += 2 } }
    const h = cols.map(col => col.reduce((m, c) => m + 2.8 + c.pins.length, 0)); return s + Math.max(...h) * 1.6
  }
  const order = cols => { // settle blocks and pins next to what they connect to
    const y = new Map(), place = () => cols.forEach(col => { let q = 0; for (const c of col) { q += 2; for (const p of c.pins) y.set(p, q++) } }); place()
    const pull = p => { const o = pairs.filter(([a, b]) => a.pin === p || b.pin === p).map(([a, b]) => y.get(a.pin === p ? b.pin : a.pin)); return o.length ? o.reduce((a, b) => a + b, 0) / o.length : y.get(p) }
    for (let i = 0; i < 6; i++) for (const col of [cols[1 - i % 2], cols[i % 2]]) { for (const c of col) { const m = new Map(c.pins.map(p => [p, pull(p)])); c.pins.sort((a, b) => m.get(a) - m.get(b)) } const m = new Map(col.map(c => [c, c.pins.reduce((s, p) => s + pull(p), 0) / c.pins.length])); col.sort((a, b) => m.get(a) - m.get(b)); place() }
  }
  for (let bits = 0; bits < 2 ** Math.min(n - 1, 9); bits++) { const cols = [[hub], []]; let b = 0; for (const c of comps) if (c !== hub) { cols[b < 9 ? (bits >> b) & 1 ^ 1 : 1].push(c); b++ } if (n > 1 && !cols[1].length) continue; order(cols); const s = score(cols); if (!best || s < best.s) best = { s, cols: cols.map(c => [...c]), pins: new Map(comps.map(c => [c, [...c.pins]])) } }
  for (const c of comps) c.pins = best.pins.get(c); return best.cols
}

/**
 * wiringDiagram(design, {width = 280, onWire}) -> SVGElement, or null when nothing is wired.
 * width picks the layout: under 480 is the compact one for the side panel, wider has more room and part names.
 * onWire(index, wire) runs when a wire is picked, with null when it is let go. The element also has select(index|null).
 */
export function wiringDiagram(design, { width = 280, onWire } = {}) {
  const { comps, wires } = readWiring(design); if (!wires.length) return null
  const big = width >= 480, W = big ? 720 : 280, T = big ? 15 : 12, S = big ? 13 : 0, row = big ? 28 : 23, cols = arrange(comps, wires), colW = big ? 208 : 92, pad = big ? 14 : 8
  // Rows: left pins on whole rows, right pins half a row lower, so level runs never share a line
  const place = new Map(), blocks = []; let H = 0
  cols.forEach((col, k) => { let y = 6 + k * row / 2; for (const c of col) { const title = wrap(c.name, T, colW - pad * 2 - (big ? 26 : 0)), sub = big && c.part && key(c.part) !== key(c.name) ? wrap(c.part, S, colW - pad * 2)[0] : '', head = title.length * T * 1.22 + (sub ? S * 1.4 : 0) + (big ? 18 : 11), y0 = y; y = Math.ceil((y + head - (k * row / 2)) / row) * row + k * row / 2; const gap = y - y0 - head; for (const p of c.pins) { place.set(p, { k, y: y + row / 2 - 4, x: k ? W - colW : colW }); y += row } blocks.push({ c, k, y: y0, h: y - y0 + 2, title, sub, gap }); y += big ? 20 : 13 } H = Math.max(H, y) })
  const height = H - (big ? 10 : 5), x0 = colW, x1 = W - colW
  // One upright track per wire. Wires whose uprights don't overlap may share a track.
  const spread = new Map(); for (const c of comps) for (const p of c.pins) p.wires.forEach((i, n) => spread.set(p.name + '|' + c.name + '|' + i, (n - (p.wires.length - 1) / 2) * (big ? 8 : 6)))
  const runs = wires.map(w => { const seen = new Set(), pts = w.ends.filter(e => !seen.has(e.pin) && seen.add(e.pin)).map(e => { const q = place.get(e.pin); return { ...q, y: q.y + spread.get(e.pin.name + '|' + e.comp.name + '|' + w.i) } }), ys = pts.map(p => p.y); return { w, pts, lo: Math.min(...ys), hi: Math.max(...ys), left: pts.filter(p => !p.k), right: pts.filter(p => p.k) } })
  const tracks = [], pull = r => { const l = r.left.reduce((s, p) => s + p.y, 0) / (r.left.length || 1), q = r.right.reduce((s, p) => s + p.y, 0) / (r.right.length || 1); return !r.right.length ? -1e4 + (r.hi - r.lo) : !r.left.length ? 1e4 - (r.hi - r.lo) : l < q ? -l : l }
  // Order tracks so level runs cross as few uprights as possible, by trying swaps
  let list = runs.filter(r => r.hi - r.lo > 0.5).sort((a, b) => pull(a) - pull(b)); const bumps = l => { let n = 0; l.forEach((r, i) => l.forEach((o, j) => { if (i === j) return; for (const p of r.pts) if ((p.k ? j > i : j < i) && p.y > o.lo - 2 && p.y < o.hi + 2) n++ })); return n }
  for (let pass = 0, now = bumps(list); pass < 5; pass++) { let better = false; for (let i = 0; i < list.length; i++) for (let j = 0; j < list.length; j++) if (i !== j) { const t = [...list]; t.splice(j, 0, ...t.splice(i, 1)); const s = bumps(t); if (s < now) { now = s; list = t; better = true } } if (!better) break }
  for (const r of list) { const last = tracks.at(-1); if (last && last.every(o => r.lo > o.hi + 10 || r.hi < o.lo - 10) && tracks.length > 6) last.push(r); else tracks.push([r]) }
  const step = Math.min(big ? 22 : 13, (x1 - x0 - (big ? 60 : 20)) / Math.max(1, tracks.length - 1)), base = (x0 + x1) / 2 - step * (tracks.length - 1) / 2; tracks.forEach((t, i) => t.forEach(r => { r.x = base + i * step }))
  const n1 = v => +v.toFixed(2), bend = (r, p) => { // from a pin, level to the track, round the corner, to the middle of the run
    if (r.x === undefined) return ''; const c = Math.min(big ? 8 : 5, Math.abs(r.x - p.x) * 0.8), top = p.y === r.lo, end = p.y === r.hi, d = p.k ? 1 : -1; if (!top && !end) return `M${p.x} ${n1(p.y)}H${n1(r.x)}`; const s = top ? 1 : -1, q = Math.min(c, (r.hi - r.lo) / 2); return `M${p.x} ${n1(p.y)}H${n1(r.x + d * q)}Q${n1(r.x)} ${n1(p.y)} ${n1(r.x)} ${n1(p.y + s * q)}V${n1((r.lo + r.hi) / 2)}` }
  const svg = el('svg', { viewBox: `0 0 ${W} ${Math.ceil(height)}`, role: 'group', 'aria-label': `Wiring diagram, ${wires.length} wires between ${comps.map(c => c.name).join(', ')}` }); svg.style.cssText = `display:block;width:100%;height:auto;max-width:${big ? 1100 : 420}px;stroke:none;font-family:Archivo,system-ui,sans-serif;overflow:visible`
  const layer = el('g'), lines = []; let picked = null
  const select = (i, tell) => { picked = i; svg.dataset.picked = i ?? ''; lines.forEach((g, n) => { g.style.opacity = i == null || n === i ? 1 : 0.16; g.setAttribute('aria-pressed', n === i); g.querySelector('.core').setAttribute('stroke-width', n === i ? thick(n) + 1.4 : thick(n)) }); if (i != null) layer.append(lines[i]); const on = i == null ? null : new Set(wires[i].ends.map(e => e.pin)); dots.forEach(([p, g]) => { g.style.opacity = !on || on.has(p) ? 1 : 0.4 }); if (tell) onWire?.(i, i == null ? null : wires[i]) }
  const power = w => w.ends.some(e => isPlus(e.pin.name)) || w.ends.some(e => isMinus(e.pin.name)), thick = i => (power(wires[i]) ? 3.2 : 2.2) * (big ? 1.25 : 1)
  runs.forEach((r, i) => {
    const d = r.pts.map(p => r.x === undefined ? `M${r.pts[0].x} ${n1(p.y)}H${r.pts.at(-1).x}` : bend(r, p)).join(''), c = hue(r.w.colour), dark = r.w.colour === 'black' || r.w.colour === 'brown', joints = r.pts.filter(p => p.y !== r.lo && p.y !== r.hi)
    const g = el('g', { role: 'button', tabindex: 0, 'aria-pressed': false, 'aria-label': `Wire ${i + 1}, ${r.w.colour}: ${r.w.from} to ${r.w.to}` }, el('path', { d, fill: 'none', stroke: '#fff', 'stroke-opacity': 0, 'stroke-width': big ? 16 : 11, 'pointer-events': 'stroke' }), el('path', { d, fill: 'none', stroke: dark ? '#dbe5ff' : '#0b2590', 'stroke-width': thick(i) + (dark ? 1.8 : 2.4), 'stroke-linejoin': 'round' }), el('path', { d, class: 'core', fill: 'none', stroke: c, 'stroke-width': thick(i), 'stroke-linejoin': 'round' }), ...joints.map(p => el('circle', { cx: n1(r.x), cy: n1(p.y), r: thick(i) * 1.05, fill: c, stroke: dark ? '#dbe5ff' : '#0b2590', 'stroke-width': 1 })))
    g.style.cssText = 'cursor:pointer;outline-offset:2px;transition:opacity .16s'; const go = () => select(picked === i ? null : i, true); g.onclick = e => { e.stopPropagation(); go() }; g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go() } else if (e.key === 'Escape' && picked != null) select(null, true) }
    lines.push(g); layer.append(g)
  })
  const dots = []; svg.append(layer)
  for (const b of blocks) {
    const x = b.k ? x1 : 0, g = el('g', {}, el('rect', { x, y: b.y, width: colW, height: b.h, rx: big ? 14 : 10, fill: '#fff' })); let ty = b.y + (big ? 13 : 8) + T * 0.78
    if (big) g.append(el('path', { d: GLYPH[b.c.kind] || GLYPH.part, transform: `translate(${x + colW - pad - 21} ${b.y + 10}) scale(.9)`, fill: 'none', stroke: '#1238c9', 'stroke-width': 1.8, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }))
    const text = (s, y, size, weight, fill, tx = x + pad, anchor) => el('text', { x: tx, y, 'font-size': size, 'font-weight': weight, fill, 'text-anchor': anchor }, s)
    b.title.forEach(t => { g.append(text(t, ty, T, 680, '#0a1330')); ty += T * 1.22 }); if (b.sub) g.append(text(b.sub, ty + 1, S, 450, '#46507a'))
    for (const p of b.c.pins) { const q = place.get(p), plus = isPlus(p.name), minus = isMinus(p.name), r = big ? 6.5 : 5, cy = q.y, tag = el('g', {})
      tag.append(...(p.name ? [text(p.name.replace(/^-$/, '\u2212'), cy + T * 0.35, T, 560, '#0a1330', b.k ? q.x + r + (big ? 8 : 5) : q.x - r - (big ? 8 : 5), b.k ? 'start' : 'end')] : [text(b.c.kind === 'motor' ? big ? 'Either way round' : '2 wires' : big ? 'Pin not named' : 'which pin?', cy + T * 0.35, T * 0.92, 450, '#46507a', b.k ? q.x + r + (big ? 8 : 5) : q.x - r - (big ? 8 : 5), b.k ? 'start' : 'end')]))
      const tall = Math.max(r, (p.wires.length - 1) * (big ? 4 : 3) + (big ? 5 : 4)); tag.append(el('rect', { x: q.x - r, y: cy - tall, width: 2 * r, height: 2 * tall, rx: r, fill: plus ? '#e02f44' : minus ? '#0a1330' : '#1238c9', stroke: '#fff', 'stroke-width': 1.6 })); if (plus || minus) tag.append(el('path', { d: `M${q.x - r * 0.5} ${cy}H${q.x + r * 0.5}${plus ? `M${q.x} ${cy - r * 0.5}V${cy + r * 0.5}` : ''}`, stroke: '#fff', 'stroke-width': 1.5, 'stroke-linecap': 'round' }))
      tag.style.transition = 'opacity .16s'; g.append(tag); dots.push([p, tag]) }
    svg.append(g)
  }
  svg.onclick = () => { if (picked != null) select(null, true) }; svg.select = i => select(i ?? null, false)
  return svg
}
