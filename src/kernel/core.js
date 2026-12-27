// Caddy's CAD layer. A small, forgiving vocabulary on top of OpenCascade (see engine.js for how it stays fast).
// Small vocabulary = short prompts and short answers, which is what keeps cheap models accurate.
import * as G from './engine.js'
import { buildTree, probeOverlap } from './mesh.js'
import { FLIPS } from './print.js'
import { cleanSim } from '../../shared/protocol.js'

export const setOC = G.setOC
export const stats = G.stats
const DIRS = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1], '-X': [-1, 0, 0], '-Y': [0, -1, 0], '-Z': [0, 0, -1] }
const num = (v, what) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw Error(`${what} must be a number, got ${v}`); return v }
const pos = (v, what) => { if (num(v, what) <= 0) throw Error(`${what} must be greater than 0, got ${v}`); return v }
const need = s => { if (!(s instanceof S)) throw Error('expected a shape'); return s }
const list = a => a.flat(Infinity).map(need)

let warnings = []
const warn = w => warnings.push(w)

class S {
  constructor(g, T = G.ID) { this.g = g; this.T = T }
  _rel(l) { const back = G.inv(this.T); return list(l).map(o => ({ g: o.g, T: G.mul(back, o.T) })) }
  add(...o) { const l = this._rel(o); return l.length ? new S(G.fuseGeo([{ g: this.g, T: G.ID }, ...l]), this.T) : this }
  cut(...o) { const l = this._rel(o); return l.length ? new S(G.cutGeo(this.g, l), this.T) : this }
  and(o) { return new S(G.commonGeo(this.g, this._rel([o])[0]), this.T) }
  move(x = 0, y = 0, z = 0) { return new S(this.g, G.mul(G.shift(num(x, 'move x'), num(y, 'move y'), num(z, 'move z')), this.T)) }
  rot(deg, axis = 'Z', at = [0, 0, 0]) { return new S(this.g, G.mul(G.turn(num(deg, 'rot angle'), DIRS[axis] || axis, at), this.T)) }
  mirror(plane = 'YZ') {
    const d = { YZ: 0, XZ: 1, XY: 2 }[plane]; if (d === undefined) throw Error(`mirror: unknown plane ${plane}, use YZ, XZ or XY`)
    return new S(G.mirrorGeo(this.g), this.T.map((v, i) => ((i >> 2) === d ? -v : v) * (i % 4 === 0 ? -1 : 1) + 0))
  }
  // which: 'all', 'top', 'bottom', 'vertical', or a function that picks edges. If r can't fit it steps down and says so.
  _round(kind, r, which) { pos(r, kind); return (this.g.gear && bevelGear(this, r, which)) || new S(G.roundGeo(this.g, this.T, kind, r, which), this.T) }
  fillet(r, which = 'all') { return this._round('fillet', r, which) }
  chamfer(r, which = 'all') { return this._round('chamfer', r, which) }
  get box() { const [a, b] = this._b ??= G.exactBox(this.g, this.T); return { min: a, max: b, size: b.map((v, i) => v - a[i]) } }
  get volume() { return G.volumeOf(this.g) }
  get solids() { return G.solidsOf(this.g) }
  get s() { return G.placed(this.g, this.T) }
}

// Bevelling a gear edge by edge is slow, and real gears aren't made that way: slope the tooth tips instead.
function bevelGear(s, r, which) {
  const { h, gear } = s.g, up = s.T[10]; if (typeof which === 'function' || which === 'vertical' || (Math.abs(up) < 0.999 && which !== 'all')) return null
  const q = Math.min(r, h * 0.4, gear.m * 0.8), top = which === 'all' || (which === 'top') === up > 0, low = which === 'all' || (which === 'bottom') === up > 0, L = gear.outline
  const g = G.stack([...(low ? [[L(q), 0], [L(0), q]] : [[L(0), 0]]), ...(top ? [[L(0), h - q], [L(q), h]] : [[L(0), h]])])
  const holes = s.g.loops.slice(1).map(l => ({ g: G.prism([l], h + 2), T: G.shift(0, 0, -1) }))
  return new S(holes.length ? G.cutGeo(g, holes) : g, s.T)
}

const TURN = { Z: G.ID, X: G.turn(90, DIRS.Y), '-X': G.turn(-90, DIRS.Y), Y: G.turn(-90, DIRS.X), '-Y': G.turn(90, DIRS.X), '-Z': G.turn(180, DIRS.X) }
const place = (g, at, axis = 'Z') => {
  const t = TURN[axis]; if (!t) throw Error(`unknown axis ${axis}`)
  return new S(g, G.mul(G.shift(...[0, 1, 2].map(i => num(at[i], 'at'))), t))
}
const outline = (pts, what) => {
  if (!Array.isArray(pts) || pts.length < 3) throw Error(`${what} needs at least 3 points`)
  let p = pts.map(q => [num(q?.[0], `${what} point`), num(q?.[1], `${what} point`)])
  p = p.filter((q, i) => { const o = p[(i + p.length - 1) % p.length]; return Math.hypot(q[0] - o[0], q[1] - o[1]) > 1e-5 })
  if (p.length < 3) throw Error(`${what} needs at least 3 different points`)
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]), n = p.length
  if (n <= 400) for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    const a = p[i], b = p[i + 1], c = p[j], d = p[(j + 1) % n]; if (d === a) continue
    if (side(a, b, c) * side(a, b, d) < -1e-9 && side(c, d, a) * side(c, d, b) < -1e-9) throw Error(`${what}: the outline crosses itself near [${a.map(v => +v.toFixed(1))}]. List the points in order around the shape.`)
  }
  return p
}
const HALF = 180 / Math.PI

// Every primitive sits ON `at`: its base is centred there and it grows along `axis`.
export const kit = {
  box(w, d, h, { r = 0, at = [0, 0, 0], axis } = {}) {
    pos(w, 'box width'); pos(d, 'box depth'); pos(h, 'box height')
    const m = Math.min(w, d) / 2 - 0.01
    if (r > m) { warn(`corner radius ${+r.toFixed(2)} mm did not fit, used ${m.toFixed(1)} mm`); r = m }
    return place(G.prism([G.roundRect(w, d, r)], h), at, axis)
  },
  cyl(r, h, { at = [0, 0, 0], axis } = {}) { return place(G.prism([G.circle(0, 0, pos(r, 'cyl radius'))], pos(h, 'cyl height')), at, axis) },
  tube(ro, ri, h, { at = [0, 0, 0], axis } = {}) {
    if (ri >= ro) throw Error('tube: inner radius must be smaller than outer radius')
    return place(G.prism([G.circle(0, 0, pos(ro, 'tube outer radius')), G.circle(0, 0, pos(ri, 'tube inner radius'))], pos(h, 'tube height')), at, axis)
  },
  cone(r1, r2, h, { at = [0, 0, 0], axis } = {}) {
    const p = [[0, 0]]; if (r1 > 0) p.push([r1, 0]); if (r2 > 0) p.push([r2, pos(h, 'cone height')]); p.push([0, pos(h, 'cone height')])
    if (p.length < 3) throw Error('cone needs a base or a top radius')
    return place(G.lathe(p), at, axis)
  },
  ball(r, { at = [0, 0, 0] } = {}) { return place(G.sphere(pos(r, 'ball radius')), at) },
  // Extrude a closed outline [[x,y],...] upward by h. r rounds its corners.
  poly(pts, h, { at = [0, 0, 0], axis, r = 0 } = {}) {
    const p = outline(pts, 'poly')
    return place(G.prism([r > 0 ? G.roundPoly(p, r, warn) : G.chain(p)], pos(h, 'poly height')), at, axis)
  },
  // Spin a closed profile [[radius,z],...] around Z.
  spin(pts, { at = [0, 0, 0], axis } = {}) { return place(G.lathe(outline(pts, 'spin')), at, axis) },
  // A bar with round ends, for slots and vents.
  slot(len, w, h, { at = [0, 0, 0], axis, angle = 0 } = {}) {
    if (len <= w) throw Error('slot: length must be larger than width')
    const s = place(G.prism([G.roundRect(len, pos(w, 'slot width'), w / 2 - 0.005)], pos(h, 'slot height')), at, axis)
    return angle ? new S(s.g, G.mul(s.T, G.turn(num(angle, 'slot angle'), DIRS.Z))) : s
  },
  // Cutter for a screw: clearance hole with an optional counterbore at the far end.
  screw(d, h, { at = [0, 0, 0], axis, head = 0, headH = 0 } = {}) {
    const s = kit.cyl(d / 2, h), b = head ? s.add(kit.cyl(head / 2, headH + 0.01, { at: [0, 0, h - headH] })) : s
    return place(b.g, at, axis)
  },
  // True involute spur gear. A tooth points along +X before any rotation.
  gear(m, teeth, h, { at = [0, 0, 0], axis, bore = 0, pa = 20, backlash = 0.1 } = {}) {
    if (teeth < 8) throw Error('gear needs at least 8 teeth')
    teeth = Math.round(num(teeth, 'gear teeth')); pos(m, 'gear module'); pos(h, 'gear height')
    const rp = m * teeth / 2, rb = rp * Math.cos(pa / HALF), ra = rp + m, rf = rp - 1.25 * m
    const roll = r => { const a = Math.acos(Math.min(1, rb / r)); return Math.tan(a) - a }
    const half = Math.PI / (2 * teeth) - backlash / (2 * rp) + roll(rp), r0 = Math.max(rb, rf), N = 4
    const P = (r, a) => [r * Math.cos(a), r * Math.sin(a)]
    const outline = trim => { // trim: how much to take off the tooth tips
      // Flank points bunch up near the base circle, where the curve bends most.
      const s = [], ra_ = ra - trim, flank = Array.from({ length: N + 1 }, (_, i) => r0 + (ra_ - r0) * (i / N) ** 1.5)
      for (let t = 0; t < teeth; t++) {
        const c = t * 2 * Math.PI / teeth, L = r => c - half + roll(r), H = r => c + half - roll(r)
        if (rf < rb - 0.001) s.push({ t: 'l', p: [P(rf, c - half)] })
        s.push({ t: 'b', p: flank.slice(0, -1).map(r => P(r, L(r))) }, { t: 'a', p: [P(ra_, L(ra_)), P(ra_, c)] }, { t: 'b', p: flank.slice(1).reverse().map(r => P(r, H(r))) })
        if (rf < rb - 0.001) s.push({ t: 'l', p: [P(r0, c + half)] })
        s.push({ t: 'a', p: [P(Math.min(rf, r0), c + half), P(Math.min(rf, r0), c + Math.PI / teeth)] })
      }
      return { s }
    }
    let g = new S(G.prism([outline(0)], h))
    if (bore) g = g.cut(kit.cyl(bore / 2, h + 2, { at: [0, 0, -1] }))
    return place(Object.assign(g.g, { gear: { m, outline } }), at, axis)
  },
  times: (n, fn) => Array.from({ length: Math.max(0, Math.floor(n)) }, (_, i) => fn(i)),
  join: (...a) => { const l = list(a); if (!l.length) throw Error('join needs at least one shape'); return l[0].add(l.slice(1)) },
}

const NAMES = 'box,cyl,tube,cone,ball,poly,spin,slot,screw,gear,times,join'
// Names that generated code must not reach. The worker also removes the real ones before any code runs.
export const HIDDEN = ['self', 'window', 'globalThis', 'document', 'location', 'navigator', 'fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker', 'SharedWorker', 'postMessage', 'close', 'onmessage', 'addEventListener', 'Function', 'setTimeout', 'setInterval', 'process', 'require', 'global']

// OpenCascade throws numbers and opaque objects. Say what was being done, and to which part.
function explain(e, part) {
  const doing = G.activity(), of = part ? ` in the part "${part}"` : ''
  if (e instanceof RangeError && /call stack/i.test(e.message)) return Error(`The code calls itself without end${of}.`)
  if (e instanceof Error && e.message && !(typeof WebAssembly !== 'undefined' && (e instanceof WebAssembly.RuntimeError || (WebAssembly.Exception && e instanceof WebAssembly.Exception)))) {
    if (e instanceof SyntaxError) return Error(`The code has a typing mistake: ${e.message}`)
    if (e instanceof ReferenceError || e instanceof TypeError) return Error(`The code has a mistake${of}: ${e.message}`)
    return Error(part && !e.message.includes(part) ? `Part "${part}": ${e.message}` : e.message)
  }
  return Error(`The geometry engine failed while ${doing || 'building the shape'}${of}. Try slightly different sizes, or overlap the shapes by a small amount.`)
}

export function run(code, params) {
  warnings = []; G.setActivity(''); G.trim()
  let out
  try {
    const fn = new Function('k', 'p', ...HIDDEN, `"use strict";const {${NAMES}}=k;{\n${code}\n}`)
    out = fn(kit, { ...params })
  } catch (e) { throw explain(e) }
  if (out instanceof S) out = [{ name: 'Part', shape: out }]
  const motion = Array.isArray(out?.motion) ? out.motion : [], sim = out?.sim
  if (!Array.isArray(out) && Array.isArray(out?.parts)) out = out.parts
  if (!Array.isArray(out) || !out.length) throw Error('The code must return a list of parts: return [{name, shape}]')
  if (out.length > 200) throw Error('That is more than 200 parts. Join some of them.')
  const seen = new Set()
  const parts = out.map((o, i) => {
    if (!(o?.shape instanceof S)) throw Error(`Part ${i + 1} (${o?.name || 'unnamed'}) has no shape`)
    let name = String(o.name || `Part ${i + 1}`).slice(0, 60); while (seen.has(name)) name += ' (2)'; seen.add(name)
    let v; try { v = o.shape.volume; G.warningsOf(o.shape.g, warnings) } catch (e) { throw explain(e, name) }
    if (!(v > 0.01)) throw Error(`Part "${name}" is empty: the cuts removed all of it`)
    return { name, shape: o.shape, color: /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : null, kind: o.kind === 'bought' ? 'bought' : 'print', explode: Array.isArray(o.explode) && o.explode.length === 3 ? o.explode.map(Number) : null, flip: FLIPS.includes(o.flip) ? o.flip : null }
  })
  return { parts, motion: cleanMotion(motion, seen), sim: cleanSim(sim, seen), warnings: [...new Set(warnings)] }
}

// How the thing moves in use: spin, swing or slide, per group of parts. See motion.js for the exact maths.
const nums = (a, n) => Array.isArray(a) && a.length === n && a.every(v => Number.isFinite(+v)) ? a.map(Number) : null
const cleanMotion = (motion, names) => motion.filter(m => m && ['spin', 'swing', 'slide'].includes(m.type) && Array.isArray(m.parts)).map(m => {
  const o = { parts: m.parts.filter(n => names.has(n)), type: m.type, axis: DIRS[m.axis] || nums(m.axis, 3) || DIRS.Z, at: nums(m.at, 3) || [0, 0, 0], rpm: Number.isFinite(+m.rpm) && m.rpm !== null && m.rpm !== undefined ? +m.rpm : 20, amount: +m.amount || 0, period: +m.period > 0 ? +m.period : 3 }
  if (+m.phase) o.phase = +m.phase
  if (Array.isArray(m.path) && m.path.length > 1 && m.path.every(v => Number.isFinite(+v))) o.path = m.path.slice(0, 1000).map(Number)
  return o
}).filter(m => m.parts.length)

export function meshPart(p, tol = 0.06, ang = 0.25) {
  try {
    const { g, T } = p.shape, m = G.meshOf(g, tol, ang), v = G.turnPoints(m.v, T, false), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < v.length; i++) { const a = i % 3; if (v[i] < lo[a]) lo[a] = v[i]; if (v[i] > hi[a]) hi[a] = v[i] }
    return { name: p.name, color: p.color, kind: p.kind, explode: p.explode, flip: p.flip, box: { min: lo, max: hi, size: hi.map((q, i) => q - lo[i]) }, volume: p.shape.volume, v, n: G.turnPoints(m.n, T, true), i: m.i.slice(), e: G.turnPoints(m.e, T, false), solids: p.shape.solids }
  } catch (e) { throw explain(e, p.name) }
}

const hit = (a, b) => [0, 1, 2].every(i => a.min[i] < b.max[i] - 0.05 && b.min[i] < a.max[i] - 0.05)
// Parts that occupy the same space. Rays through the meshes find suspects cheaply; only those get a true solid intersection.
export function clashes(parts, meshes = parts.map(p => meshPart(p))) {
  const out = [], tree = i => meshes[i].tree ??= buildTree(meshes[i])
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    if (!hit(meshes[i].box, meshes[j].box) || !probeOverlap(tree(i), tree(j))) continue
    const v = G.overlap(parts[i].shape, parts[j].shape)
    if (v > 0.5) out.push({ a: parts[i].name, b: parts[j].name, mm3: +v.toFixed(1) })
  }
  return out
}
export function step(parts) {
  const l = parts.map(p => ({ shape: p.shape.s, name: p.name, color: p.color || '#c9d2e3' }))
  try { return G.exportSTEP(l, { unit: 'MM', modelUnit: 'MM' }) } catch (e) { G.setActivity('writing the STEP file'); throw explain(e) } finally { l.forEach(o => o.shape.delete()) }
}
