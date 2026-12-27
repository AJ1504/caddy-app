// Will it print, and does it fit together? Works on finished meshes, so it costs almost nothing.
import { buildTree, crossings } from './mesh.js'
import { layFlat } from './print.js'

const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1)
const mm = v => (v < 10 ? +v.toFixed(1) : Math.round(v)) + ' mm'
const cm2 = a => a >= 100 ? +(a / 100).toFixed(1) + ' square cm' : Math.max(1, Math.round(a)) + ' square mm'

// Triangles as [centre-ish sampling frame]: area, real normal, and lowest point.
function facets({ v, i }) {
  const o = []
  for (let t = 0; t < i.length; t += 3) {
    const a = i[t] * 3, b = i[t + 1] * 3, c = i[t + 2] * 3, ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2], wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2]
    const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx, l = Math.hypot(x, y, z); if (l < 1e-9) continue
    o.push({ a, b, c, area: l / 2, n: [x / l, y / l, z / l], lo: Math.min(v[a + 2], v[b + 2], v[c + 2]), hi: Math.max(v[a + 2], v[b + 2], v[c + 2]) })
  }
  return o
}
const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b) } return r }
// Spread sample points over triangles, one per `each` mm2.
function* samples(v, tris, each) {
  let owed = 0.5, k = 0
  for (const f of tris) {
    owed += f.area / each
    while (owed >= 1) { owed--; k++; let p = halton(k, 2), q = halton(k, 3); if (p + q > 1) { p = 1 - p; q = 1 - q } const r = 1 - p - q; yield [f, [0, 1, 2].map(j => v[f.a + j] * r + v[f.b + j] * p + v[f.c + j] * q)] }
  }
}

const BRIDGE = 16, LEDGE = 1.2, SKIN = 1.05
// Area (mm2) that would be printed over thin air: steeper than 45 degrees, not close to the bed, not a short bridge, not a tiny ledge.
export function overhang(flat, tree = buildTree(flat), tris = facets(flat)) {
  const down = tris.filter(f => f.n[2] < -0.72 && f.hi > SKIN), all = down.reduce((s, f) => s + f.area, 0); if (all < 1) return { area: 0, raw: 0 }
  const each = Math.max(0.4, all / 700); let bad = 0
  for (const [, p] of samples(flat.v, down, each)) {
    if (p[2] < SKIN) continue
    const z = p[2] - 0.3; let ok = false
    // Another surface right underneath means it rests on something.
    for (let k = 0; k < 6 && !ok; k++) {
      const a = k * Math.PI / 6 + 0.02, x = Math.cos(a), y = Math.sin(a), f = crossings(tree, p[0], p[1], z, x, y, 0, BRIDGE)[0], b = crossings(tree, p[0], p[1], z, -x, -y, 0, BRIDGE)[0]
      // Walls on both sides close enough to string filament across, or one wall right next to it.
      ok = (f && b && f[0] + b[0] <= BRIDGE) || (f && f[0] < LEDGE) || (b && b[0] < LEDGE)
    }
    if (!ok) bad += each
  }
  return { area: bad, raw: all }
}

// Thinnest wall: go straight in from the surface until coming out of a roughly parallel face.
export function thinnest(part, tree = buildTree(part), tris = facets(part)) {
  const total = tris.reduce((s, f) => s + f.area, 0), each = Math.max(0.15, total / 2200), hits = []
  for (const [f, p] of samples(part.v, tris, each)) {
    const n = f.n, c = crossings(tree, p[0] - n[0] * 1e-3, p[1] - n[1] * 1e-3, p[2] - n[2] * 1e-3, -n[0], -n[1], -n[2], 1.3).find(q => q[1] > 0); if (!c) continue
    // Come back from the other side, a little off: a real wall is still about as thick there, an edge or a point isn't.
    const d = c[0] + 1e-3; let same = 0
    const t = Math.abs(n[2]) < 0.9 ? [n[1], -n[0], 0] : [0, n[2], -n[1]], l = Math.hypot(...t), a = t.map(q => q / l), b = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]]
    for (const [i, j] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) {
      const o = [0, 1, 2].map(k => p[k] - n[k] * d / 2 + a[k] * i + b[k] * j)
      const x = crossings(tree, ...o, ...n, 1.5)[0], y = crossings(tree, ...o, -n[0], -n[1], -n[2], 1.5)[0]
      if (x && y && x[1] > 0 && y[1] > 0 && Math.abs(x[0] + y[0] - d) < 0.12) same++
    }
    if (same >= 3) hits.push(d)
  }
  hits.sort((a, b) => a - b)
  const least = Math.max(4, Math.ceil(5 / each)) // ignore anything smaller than about 5 mm2
  return hits.length >= least ? hits[Math.floor(least / 2)] : null
}

export function meshVolume({ v, i }) {
  let s = 0
  for (let t = 0; t < i.length; t += 3) { const a = i[t] * 3, b = i[t + 1] * 3, c = i[t + 2] * 3; s += v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1]) + v[a + 1] * (v[b + 2] * v[c] - v[b] * v[c + 2]) + v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c]) }
  return s / 6
}
const PLA = 1.24e-3, INFILL = 0.25, SHELL = 0.9
export const gramsOf = (volume, area) => { const skin = Math.min(volume, area * SHELL); return PLA * (skin + (volume - skin) * INFILL) }

function fits(flat, bed) {
  const [X, Y, Z] = bed, e = 0.01; if (flat.size[2] > Z + e) return { ok: false, tall: true }
  const at = deg => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); let a = Infinity, b = -Infinity, d = Infinity, f = -Infinity; for (let k = 0; k < flat.v.length; k += 3) { const x = flat.v[k] * c - flat.v[k + 1] * s, y = flat.v[k] * s + flat.v[k + 1] * c; if (x < a) a = x; if (x > b) b = x; if (y < d) d = y; if (y > f) f = y } return b - a <= X + e && f - d <= Y + e }
  if (flat.size[0] <= X + e && flat.size[1] <= Y + e) return { ok: true, deg: 0 }
  for (const deg of [90, 45, 30, 60, 15, 75, 135, 120, 150]) if (at(deg)) return { ok: true, deg }
  return { ok: false }
}

// parts: kernel meshes. clashes: [{a,b,mm3}] from the kernel. Returns the most serious things first.
export function check(parts, { bed = [220, 220, 250], clashes = [] } = {}) {
  const items = [], say = (level, title, detail, part) => items.push(part ? { level, title, detail, part } : { level, title, detail })
  const print = parts.filter(p => p.kind !== 'bought'); let grams = 0, turned = [], support = [], thinWarn = false
  for (const c of clashes) say('bad', `${c.a} and ${c.b} overlap`, `They try to fill the same space (about ${c.mm3 < 10 ? c.mm3 : Math.round(c.mm3)} cubic mm), so they can't both fit. Move one or give it more room.`, c.a)
  for (const p of print) {
    const flat = p.flat ??= layFlat(p), tris = p.facets ??= facets(flat), tree = p.flatTree ??= buildTree(flat), name = p.name
    const area = tris.reduce((s, f) => s + f.area, 0), vol = Math.abs(p.volume); grams += gramsOf(vol, area)
    const f = fits(flat, bed), dims = flat.size.map(v => Math.round(v)).join(' x ')
    if (!f.ok) say('bad', `${name} is too big for your printer`, f.tall ? `It stands ${mm(flat.size[2])} tall and your printer reaches ${mm(bed[2])}. Make it smaller or split it in two.` : `It is ${dims} mm and your bed is ${bed[0]} x ${bed[1]} mm. Make it smaller or split it in two.`, name)
    else if (f.deg) turned.push([name, f.deg])
    if (p.solids > 1) say('bad', `${name} is in ${p.solids} separate pieces`, 'Some of it is not attached to the rest and would fall off. Overlap the pieces or join them.', name)
    if (Math.abs(meshVolume(p) - vol) > 0.05 * vol + 2) say('warn', `${name} may have a broken surface`, 'Its outside does not close up cleanly. Change a size a little and look again before printing.', name)
    const wall = p.wall !== undefined ? p.wall : p.wall = thinnest(flat, tree, tris)
    if (wall !== null && wall < 0.78) say('bad', `${name} has a wall that is too thin`, `The thinnest spot is ${mm(wall)}. A normal 0.4 mm nozzle needs at least 0.8 mm, so it may come out with gaps or not at all.`, name)
    else if (wall !== null && wall < 1.18) { thinWarn = true; say('warn', `${name} has a thin wall`, `The thinnest spot is ${mm(wall)}. It will print, but it can snap. 1.2 mm or more is safer.`, name) }
    const base = tris.reduce((s, t) => s + (t.hi < 0.06 && t.n[2] < -0.9 ? t.area : 0), 0)
    if (base < 4) say('bad', `${name} has nothing flat to stand on`, 'No flat face touches the bed, so it would roll or come loose. Flatten one side or print it another way up.', name)
    else if (base < 60 && (flat.size[2] > 12 || base < 12) && flat.size[2] ** 2 > base) say('warn', `${name} stands on a small spot`, `Only ${cm2(base)} touches the bed. Turn on a brim in your slicer so it doesn't tip over.`, name)
    const o = p.over ??= overhang(flat, tree, tris)
    if (o.area > 25) {
      let better = null // would another way up avoid it?
      for (const [flip, words] of [[null, 'the way it is drawn'], ['X', 'upside down'], ['-Y', 'on its side'], ['-X', 'on its end']]) {
        if (flip === (p.flip || null)) continue
        const g = layFlat(p, flip), t = facets(g), b = t.reduce((s, q) => s + (q.hi < 0.06 && q.n[2] < -0.9 ? q.area : 0), 0)
        if (b > Math.max(80, base * 0.4) && overhang(g, buildTree(g), t).area < 8) { better = words; break }
      }
      support.push(name)
      say('warn', `${name} needs supports`, `About ${cm2(o.area)} would be printed over thin air. ${better ? `It would need none printed ${better}.` : 'Turn on supports in your slicer and snap them off afterwards.'}`, name)
    }
  }
  if (print.length) {
    if (!items.some(i => /too big/.test(i.title))) say('ok', print.length > 1 ? 'Every part fits your printer' : 'It fits your printer', turned.length ? `Turn ${list(turned.map(([n, d]) => `${n} by ${d} degrees`))} on the bed.` : `Checked against a ${bed.join(' x ')} mm printer, one part at a time.`)
    if (!support.length) say('ok', 'No supports needed', 'Nothing hangs over thin air when the parts lie the way we export them.')
    if (!items.some(i => /wall/.test(i.title)) && !thinWarn) say('ok', 'Walls are thick enough', 'Every wall we measured is at least 1.2 mm.')
    say('ok', `About ${grams < 10 ? grams.toFixed(1) : Math.round(grams)} g of filament`, `An estimate for PLA at 25% infill, about ${Math.max(1, Math.round(grams / 2.98))} m of 1.75 mm filament. Your slicer gives the exact number.`)
  }
  if (parts.length > 1 && !clashes.length) say('ok', 'Nothing collides', 'No two parts fill the same space.')
  const rank = { bad: 0, warn: 1, ok: 2 }
  return { items: items.sort((a, b) => rank[a.level] - rank[b.level]), clashes, filament: { grams: +grams.toFixed(1), metres: +(grams / 2.98).toFixed(1) } }
}
