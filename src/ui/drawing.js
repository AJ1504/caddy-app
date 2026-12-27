// Engineering drawing sheets: third-angle views, dimensions, hole callouts, numbered parts and a title block.
// One list of plain lines, arcs and words in sheet mm (y up) feeds the screen, print, PDF and DXF, so they always agree.
import { zlibSync } from 'fflate'

export const SHEETS = { A3: { w: 420, h: 297, side: 168, k: 1 }, A4: { w: 297, h: 210, side: 122, k: 0.78 }, letter: { w: 279.4, h: 215.9, side: 116, k: 0.78 } }
const SCALES = [10, 5, 4, 3, 2, 1, 1 / 2, 1 / 3, 1 / 4, 1 / 5, 1 / 10, 1 / 20, 1 / 50], TAU = 2 * Math.PI
const scaleName = s => s >= 1 ? `${s}:1` : `1:${Math.round(1 / s)}`
const mm = v => String(+(Math.abs(v) < 100 ? v.toFixed(1) : v.toFixed(1)))
// Helvetica advance widths, characters 32 to 126. Archivo at normal width is close enough to share the layout.
const HV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584]
export const textWidth = (s, size, bold) => { let w = 0; for (const c of String(s)) w += c === 'Ø' ? 778 : c === '×' ? 584 : c === '°' ? 400 : HV[c.charCodeAt(0) - 32] ?? 600; return w * size / 1000 * (bold ? 1.06 : 1) }
const cap = 0.72 // height of a capital, as part of the type size

// ---------- the drawing list ----------
function pad() {
  const items = [], put = o => { items.push(o); return o }
  return {
    items,
    line: (layer, x1, y1, x2, y2) => put({ t: 'line', layer, p: [x1, y1, x2, y2] }),
    arc: (layer, x, y, r, a = 0, b = TAU) => put({ t: 'arc', layer, c: [x, y, r, a, b] }),
    poly: (layer, p, o = {}) => put({ t: 'poly', layer, p, ...o }),
    text: (layer, x, y, s, o = {}) => put({ t: 'text', layer, x, y, s: String(s), size: 3.2, anchor: 'start', ...o }),
    disc: (layer, x, y, r, s, size, part) => put({ t: 'disc', layer, x, y, r, s: String(s), size, part }),
  }
}
const rectHit = (a, b, g = 0) => a[0] < b[2] + g && b[0] < a[2] + g && a[1] < b[3] + g && b[1] < a[3] + g
const segHit = (s, r) => { let [x1, y1, x2, y2] = s, t0 = 0, t1 = 1; const dx = x2 - x1, dy = y2 - y1; for (const [p, q] of [[-dx, x1 - r[0]], [dx, r[2] - x1], [-dy, y1 - r[1]], [dy, r[3] - y1]]) { if (Math.abs(p) < 1e-9) { if (q < 0) return false; continue } const u = q / p; if (p < 0) t0 = Math.max(t0, u); else t1 = Math.min(t1, u); if (t0 > t1) return false } return true }
const cutX = (a, b) => { const o = (p, q, r, s, u, v) => (r - p) * (v - q) - (s - q) * (u - p), [x1, y1, x2, y2] = a, [x3, y3, x4, y4] = b; return o(x1, y1, x2, y2, x3, y3) * o(x1, y1, x2, y2, x4, y4) < 0 && o(x3, y3, x4, y4, x1, y1) * o(x3, y3, x4, y4, x2, y2) < 0 }
const fit = (s, size, max, bold) => { s = String(s); let z = size; while (z > size * 0.72 && textWidth(s, z, bold) > max) z *= 0.96; if (textWidth(s, z, bold) > max) { while (s.length > 3 && textWidth(s + '...', z, bold) > max) s = s.slice(0, -1); s = s.trimEnd() + '...' } return [s, z] }

function arrow(d, layer, x, y, ax, ay, k) { const L = 3 * k, w = 0.5 * k; d.poly(layer, [x, y, x - ax * L - ay * w, y - ay * L + ax * w, x - ax * L + ay * w, y - ay * L - ax * w], { fill: true }) }
// A linear dimension between a and b (paper mm) along x (or y), its line at `at`, with extension lines from f1 and f2.
function dimension(d, { vert, a, b, at, f1, f2, text, k }) {
  if (a > b) [a, b, f1, f2] = [b, a, f2, f1]
  const P = (u, v) => vert ? [v, u] : [u, v], L = b - a, s = 3.2 * k, tw = textWidth(text, s), out = L < 7.5 * k, side = tw + 1.6 * k > L, boxes = [], l = (u1, v1, u2, v2) => d.line('dim', ...P(u1, v1), ...P(u2, v2))
  for (const [u, f] of [[a, f1], [b, f2]]) { const g = Math.sign(at - f) || 1; if (Math.abs(at - f) > 1.2 * k) l(u, f + g * 1 * k, u, at + g * 1.5 * k) }
  const ar = (u, dir) => vert ? arrow(d, 'dim', at, u, 0, dir, k) : arrow(d, 'dim', u, at, dir, 0, k)
  if (out) { l(a - 5.5 * k, at, a, at); l(b, at, b + 5.5 * k + (side ? tw : 0), at); l(a, at, b, at); ar(a, 1); ar(b, -1) } else { l(a, at, b, at); ar(a, -1); ar(b, 1); if (side) l(b, at, b + tw + 2.5 * k, at) }
  const u = side ? b + (out ? 5.5 : 2.2) * k + tw / 2 - (out ? 1.2 * k : 0) : (a + b) / 2
  // Words sit above a level line, and read from the right along an upright one.
  if (vert) { d.text('dim', at - 0.9 * k, u, text, { size: s, anchor: 'middle', rot: 90 }); boxes.push([at - 0.9 * k - s, u - tw / 2, at + 0.6 * k, u + tw / 2]) } else { d.text('dim', u, at + 0.9 * k, text, { size: s, anchor: 'middle' }); boxes.push([u - tw / 2, at - 0.6 * k, u + tw / 2, at + 0.9 * k + s]) }
  return boxes
}

const AX = { front: [0, 2], top: [0, 1], right: [1, 2] }, SEE = ['right', 'front', 'top'] // which 3D axes a view shows, and which view faces each axis
function features(info) { // what to dimension in each view of a single part
  const o = { front: { h: [], v: [], h2: [], v2: [], call: [], mark: [], axis: [] }, top: { h: [], v: [], h2: [], v2: [], call: [], mark: [], axis: [] }, right: { h: [], v: [], h2: [], v2: [], call: [], mark: [], axis: [] } }
  const groups = new Map()
  for (const r of info.rounds || []) {
    const ax = r.dir.findIndex(q => Math.abs(q) > 0.9999); if (ax < 0) continue
    const view = SEE[ax], [i, j] = AX[view], c = [r.from[i], r.from[j]], key = [view, r.hole, r.d.toFixed(1), r.hole && r.blind ? r.depth.toFixed(1) : '', r.cbore ? r.cbore.d.toFixed(1) + '/' + r.cbore.depth.toFixed(1) : ''].join()
    const at = groups.get(key) || { view, hole: r.hole, d: r.d, blind: r.blind, depth: r.depth, cbore: r.cbore, at: [] }; groups.set(key, at)
    if (!at.at.some(q => Math.hypot(q[0] - c[0], q[1] - c[1]) < 0.02)) at.at.push(c)
    o[view].mark.push([c[0], c[1], Math.max(r.d, r.cbore?.d || 0) / 2])
    for (const [w, [p, q]] of Object.entries(AX)) if (w !== view) { const up = p === ax ? 0 : 1, m = [r.from[p], r.from[q]], n = [r.to[p], r.to[q]]; if (r.hole || r.d > 3) o[w].axis.push([...m, ...n, up]) }
  }
  for (const g of groups.values()) {
    const v = o[g.view], n = g.at.length, cx = g.at.reduce((s, q) => s + q[0], 0) / n, cy = g.at.reduce((s, q) => s + q[1], 0) / n, R = g.at.map(q => Math.hypot(q[0] - cx, q[1] - cy)), ring = n >= 3 && n !== 4 && Math.max(...R) - Math.min(...R) < 0.05 && R[0] > g.d / 2
    let even = ring; if (ring) { const a = g.at.map(q => Math.atan2(q[1] - cy, q[0] - cx)).sort((p, q) => p - q); even = a.every((q, i) => Math.abs((i ? q - a[i - 1] : q + TAU - a[n - 1]) - TAU / n) < 0.02) }
    const many = n > 1 ? n + '× ' : '', lines = [`${many}Ø${mm(g.d)}${g.hole ? g.blind ? ` × ${mm(g.depth)} deep` : ' through' : ''}`]; if (g.cbore) lines.push(`Ø${mm(g.cbore.d)} × ${mm(g.cbore.depth)} counterbore`); if (even) { lines.push(`evenly on Ø${mm(2 * R[0])}`); v.ring = [...(v.ring || []), [cx, cy, R[0]]] }
    v.call.push({ lines, at: g.at, r: g.d / 2, hole: g.hole, rank: (g.hole ? 1000 : 0) + g.d })
    if (g.hole || g.d > 3) (even ? [[cx, cy]] : g.at).forEach(([x, y]) => { (g.hole ? v.h : v.h2).push(x); (g.hole ? v.v : v.v2).push(y) })
  }
  const { min, max } = info.box, near = (a, b) => Math.abs(a - b) < 0.05
  for (const [w, v] of Object.entries(o)) { // a round part needs no position for its own middle
    const [i, j] = AX[w], cx = (min[i] + max[i]) / 2, cy = (min[j] + max[j]) / 2, wide = Math.min(max[i] - min[i], max[j] - min[j])
    if ((info.rounds || []).some(r => !r.hole && SEE[r.dir.findIndex(q => Math.abs(q) > 0.9999)] === w && near(r.from[i], cx) && near(r.from[j], cy) && r.d > wide * 0.85)) for (const a of ['h', 'v']) for (const b of [a, a + 2]) v[b] = v[b].filter(q => !near(q, a === 'h' ? cx : cy))
  }
  const uniq = (l, lo, hi) => [...new Set(l.map(q => +q.toFixed(2)))].filter(q => q - lo > 0.3 && hi - q > 0.3).sort((a, b) => a - b)
  for (const [w, v] of Object.entries(o)) { const [i, j] = AX[w]; for (const [a, q] of [['h', i], ['v', j]]) { const one = uniq(v[a], min[q], max[q]).slice(0, 4), two = uniq(v[a + 2], min[q], max[q]).filter(t => one.every(o => Math.abs(o - t) > 0.05)); v[a] = [...one, ...two.slice(0, 4 - one.length)].sort((m, n) => m - n) } }
  const z = info.levels?.[2] || [], top = Math.max(0, ...z.map(q => q.area)), lo = info.box.min[2], hi = info.box.max[2]
  const big = z.filter(q => q.at - lo > 0.35 && hi - q.at > 0.35 && q.area > Math.max(12, top * 0.05)).sort((a, b) => b.area - a.area), pick = []; for (const q of big) if (pick.length < 3 && pick.every(p => Math.abs(p - q.at) > 1)) pick.push(q.at)
  o.front.v = [...new Set([...pick, ...o.front.v])].sort((a, b) => a - b).slice(0, 4)
  if (!(info.rounds || []).some(r => !r.hole && r.d > 0.85 * (max[0] - min[0]))) for (const [k, a] of [[0, 'h'], [1, 'v']]) { // wall thickness, seen from above
    const l = info.levels?.[k] || [], most = Math.max(0, ...l.map(q => q.area)), wall = l.filter(q => q.at - min[k] > 0.35 && q.at - min[k] < 0.25 * (max[k] - min[k]) && q.area > most * 0.25)[0]
    if (wall && o.top[a].length < 4 && o.top[a].every(q => Math.abs(q - wall.at) > 0.3)) o.top[a] = [...o.top[a], wall.at].sort((p, q) => p - q)
  }
  for (const w in o) { const keep = o[w].call.sort((a, b) => b.rank - a.rank), holes = keep.filter(c => c.hole).slice(0, 5); o[w].call = [...holes, ...keep.filter(c => !c.hole).slice(0, Math.max(1, 3 - holes.length))] }
  return o
}

/** opts: {design, views (from kernel.drawing), sheet:'A3'|'A4'|'letter', date, material, note, by}. Returns {w,h,scale,items,label,parts}. */
export function layout(opts) {
  const { design = {}, views: V, sheet = 'A3', date = new Date() } = opts, S = SHEETS[sheet] || SHEETS.A3, { w: W, h: H, k } = S, d = pad(), M = 10 * k, solo = V.parts.length === 1, info = solo ? { ...V.parts[0], box: V.box } : null
  const x0 = M + 5 * k, y1 = H - M - 5 * k, tb = 40 * k, size = V.box.size, F = solo ? features(info) : null, first = 8 * k, row = 7 * k
  // Rows of dimensions each view needs around it
  const round = solo && info.rounds.find(r => !r.hole && Math.abs(r.dir[2]) > 0.9999 && Math.abs(r.d - size[0]) < 0.02 && Math.abs(r.d - size[1]) < 0.02)
  const L = { front: 1 + (F?.front.v.length || 0), top: F?.top.v.length || 0 }, T = { top: F?.top.h.length || 0, front: F?.front.h.length || 0, right: F?.right.h.length || 0 }, room = n => n ? first + (n - 1) * row + 5 * k : 0
  const left = Math.max(room(L.front), room(L.top)), midX = Math.max(14 * k, room(F?.right.v.length || 0) + 4 * k), midY = Math.max(14 * k, room(Math.max(T.front, T.right)) + 6 * k), below = room(1), above = Math.max(6 * k, room(T.top)), calls = solo && (F.top.call.length || F.front.call.length || F.right.call.length)
  const spare = calls ? 40 * k : 0, needW = s => left + size[0] * s + Math.max(midX + size[1] * s, spare), needH = s => below + (size[2] + size[1]) * s + midY + above + (F?.front.call.length || F?.right.call.length ? 12 * k : 0)
  // Small parts may spread out above the title block if that lets them be drawn larger
  const room1 = [M + 5 * k, W - M - S.side - 5 * k], room2 = [M + tb + 4 * k, W - M - S.side * 0.56 - 5 * k], best = ([y, x]) => SCALES.find(q => needW(q) <= x - x0 && needH(q) <= y1 - y - 6 * k), wide = solo && (best(room2) || 0) > (best(room1) || 0), [y0, x1] = wide ? room2 : room1
  const s = best([y0, x1]) ?? Math.min((x1 - x0 - left - midX) / (size[0] + size[1]), (y1 - y0 - below - midY - above) / (size[1] + size[2])) * 0.98
  const useW = left + size[0] * s + midX + size[1] * s, fx = x0 + left + Math.max(0, (x1 - x0 - useW) / 2 - (calls ? 6 * k : 0)), slackY = y1 - y0 - (below + (size[2] + size[1]) * s + midY + above), fy = y0 + below + Math.max(0, slackY / 2)
  const O = { front: [fx, fy], right: [fx + size[0] * s + midX, fy], top: [fx, fy + size[2] * s + midY] }, busy = [], leaders = []
  const map = (view, m = s, o = O[view]) => { const b = V.views[view].box; return (x, y) => [o[0] + (x - b[0]) * m, o[1] + (y - b[1]) * m] }
  const drawView = (view, m, o, hide) => {
    const g = V.views[view], f = map(view, m, o)
    for (const [kind, layer] of [['smooth', 'smooth'], ['hidden', 'hidden'], ['visible', 'visible']]) { const q = g[kind]; if (!q || (kind === 'hidden' && hide)) continue
      for (let i = 0; i < q.lines.length; i += 4) d.line(layer, ...f(q.lines[i], q.lines[i + 1]), ...f(q.lines[i + 2], q.lines[i + 3]))
      for (const [x, y, r, a, b] of q.arcs) d.arc(layer, ...f(x, y), r * m, a, b)
      for (const c of q.curves) { const p = []; for (let i = 0; i < c.length; i += 2) p.push(...f(c[i], c[i + 1])); d.poly(layer, p) } }
    const b = g.box; return [...f(b[0], b[1]), ...f(b[2], b[3])]
  }
  const boxes = {}; for (const v of ['front', 'top', 'right']) busy.push(boxes[v] = drawView(v, s, O[v], !solo))

  if (solo) for (const v of ['top', 'front', 'right']) { // centre lines
    const f = map(v), seen = new Set(), once = (...q) => { const key = q.map(n => n.toFixed(1)).join(); if (seen.has(key)) return false; seen.add(key); return true }
    for (const [x, y, r] of F[v].mark) { const [a, b] = f(x, y), e = r * s + 2 * k; if (r * s < 0.7 || !once(a, b, 0, 0)) continue; d.line('centre', a - e, b, a + e, b); d.line('centre', a, b - e, a, b + e) }
    for (const [x, y, u, w] of F[v].axis) { const a = f(x, y), b = f(u, w), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, e = 2 * k, i = (b[0] - a[0]) / l, j = (b[1] - a[1]) / l, q = [a[0] - i * e, a[1] - j * e, b[0] + i * e, b[1] + j * e]; if (once(...q)) d.line('centre', ...q) }
    for (const [x, y, r] of F[v].ring || []) d.arc('centre', ...f(x, y), r * s)
  }
  // Dimensions: overall sizes outermost, positions measured from the lower left corner of each view
  const dim = o => busy.push(...dimension(d, { k, ...o })), B = boxes, b3 = V.box
  dim({ a: B.front[0], b: B.front[2], at: B.front[1] - first, f1: B.front[1], f2: B.front[1], text: (round ? 'Ø' : '') + mm(size[0]) })
  if (!round) dim({ a: B.right[0], b: B.right[2], at: B.right[1] - first, f1: B.right[1], f2: B.right[1], text: mm(size[1]) })
  const stack = (view, axis, list) => list.forEach((q, n) => { const c = b3.min[axis], vert = axis === AX[view][1], bx = B[view], t = mm(q - c)
    if (vert) dim({ vert: true, a: bx[1], b: bx[1] + (q - c) * s, at: bx[0] - first - n * row, f1: bx[0], f2: bx[0], text: t }); else dim({ a: bx[0], b: bx[0] + (q - c) * s, at: bx[3] + first + n * row, f1: bx[3], f2: bx[3], text: t }) })
  if (solo) for (const v of ['front', 'top', 'right']) { stack(v, AX[v][0], F[v].h); stack(v, AX[v][1], F[v].v) }
  dim({ vert: true, a: B.front[1], b: B.front[3], at: B.front[0] - first - (L.front - 1) * row, f1: B.front[0], f2: B.front[0], text: mm(size[2]) })
  // Everything a callout must keep clear of, dimension lines included
  const walls = d.items.filter(i => i.layer === 'dim' && i.t === 'line').map(i => i.p)

  // ---------- right column: title block, parts table, isometric ----------
  const cx0 = W - M - S.side, cx1 = W - M, cell = (x, y, w, h, label, value, o = {}) => { d.poly('frame2', [x, y, x + w, y, x + w, y + h, x, y + h], { close: true }); if (label) d.text('text', x + 2 * k, y + h - 3.6 * k, label, { size: 2.3 * k, soft: true }); const [t, z] = fit(value, (o.size || 3.5) * k, w - 4 * k, o.bold); d.text('text', x + 2 * k, y + 2.4 * k, t, { size: z, bold: o.bold }) }
  const iso = d2 => d2 instanceof Date ? `${d2.getFullYear()}-${String(d2.getMonth() + 1).padStart(2, '0')}-${String(d2.getDate()).padStart(2, '0')}` : String(d2), w = S.side, ix0 = wide ? x1 + 5 * k : cx0, r1 = 15 * k, r2 = 12.5 * k
  cell(cx0, M + 2 * r2, w - 34 * k, r1, 'Name', design.name || 'Untitled', { size: 6, bold: true })
  cell(cx1 - 34 * k, M + 2 * r2, 34 * k, r1, 'Third angle', '')
  cell(cx0, M + r2, w * 0.5, r2, 'Part', solo ? V.parts[0].name : `Assembly, ${V.parts.length} parts`, { size: 3.9, bold: true }); cell(cx0 + w * 0.5, M + r2, w * 0.5, r2, 'Material', opts.material || (solo ? V.parts[0].kind === 'bought' ? 'Bought part' : 'Printed plastic' : 'See parts table'))
  cell(cx0, M, w * 0.18, r2, 'Scale', scaleName(s).replace(/^1:0$/, 'Fit'), { bold: true }); cell(cx0 + w * 0.18, M, w * 0.14, r2, 'Units', 'mm'); cell(cx0 + w * 0.32, M, w * 0.24, r2, 'Date', iso(date)); cell(cx0 + w * 0.56, M, w * 0.16, r2, 'Paper', sheet === 'letter' ? 'Letter' : sheet); cell(cx0 + w * 0.72, M, w * 0.28, r2, '', 'Drawn with Caddy', { size: 3.1 })
  { const x = cx1 - 25 * k, y = M + 2 * r2 + 6 * k, q = 3.6 * k; d.arc('frame2', x, y, q); d.arc('frame2', x, y, q * 0.5); d.poly('frame2', [x + 8 * k, y - q * 0.5, x + 8 * k, y + q * 0.5, x + 15 * k, y + q, x + 15 * k, y - q], { close: true }); d.line('centre', x - q - 1.5 * k, y, x + 17 * k, y); d.line('centre', x, y - q - 1.2 * k, x, y + q + 1.2 * k) }
  let floor = M + tb + 6 * k
  if (!solo) { // parts table, numbered like the bubbles
    const max = Math.floor((H - 2 * M - tb) * 0.5 / (5.2 * k)), all = V.parts, rows = all.length > max ? all.slice(0, max - 1) : all, rh = Math.min(6 * k, (H - 2 * M - tb) * 0.46 / (rows.length + 2)), z = Math.min(3 * k, rh * 0.56), col = [0, 9 * k, w * 0.5, w * 0.68], ht = (rows.length + 1 + (rows.length < all.length ? 1 : 0)) * rh, yb = M + tb + 4 * k, yt = yb + ht
    d.poly('frame2', [cx0, yb, cx1, yb, cx1, yt, cx0, yt], { close: true })
    const put = (n, list, o) => list.forEach((t, i) => { const [q, zz] = fit(t, z, (col[i + 1] ?? w) - col[i] - 3 * k, o?.bold); d.text('text', cx0 + col[i] + 2 * k, yt - n * rh - rh / 2 - z * cap / 2, q, { size: zz, ...o }) })
    put(0, ['No.', 'Part', 'Make or buy', 'Size, mm'], { bold: true }); d.line('frame2', cx0, yt - rh, cx1, yt - rh)
    rows.forEach((p, i) => { put(i + 1, [String(i + 1), p.name, p.kind === 'bought' ? 'Buy' : 'Print', p.size.map(mm).join(' × ')], { part: p.name }); if (i) d.line('thin', cx0, yt - (i + 1) * rh, cx1, yt - (i + 1) * rh) })
    if (rows.length < all.length) put(rows.length + 1, ['', `and ${all.length - rows.length} more parts`])
    floor = yt + 6 * k
  }
  { // isometric, as large as fits
    const b = V.views.iso.box, bw = b[2] - b[0], bh = b[3] - b[1], side = solo ? 8 * k : 17 * k, ax0 = ix0 + side, ax1 = cx1 - side + (solo ? 0 : 2 * k), ay0 = floor + 8 * k, ay1 = H - M - 7 * k, fitS = Math.min((ax1 - ax0) / bw, (ay1 - ay0) / bh), m = solo ? Math.min(fitS, s * 1.5) : fitS, o = [(ax0 + ax1) / 2 - bw * m / 2, (ay0 + ay1) / 2 - bh * m / 2], box = drawView('iso', m, o, true)
    d.text('text', (ax0 + ax1) / 2, solo ? box[1] - 7 * k : floor + 1 * k, V.exploded ? 'Taken apart, not to scale' : 'Not to scale', { size: 2.6 * k, anchor: 'middle', soft: true })
    if (!solo) {
      const f = map('iso', m, o), R = Math.min(3.4 * k, (ay1 - ay0) / 14), list = V.parts.slice(0, 60).map((p, i) => ({ n: i + 1, p, a: V.anchors[p.name] && f(...V.anchors[p.name]), behind: V.anchors[p.name]?.[2] })).filter(q => q.a).sort((p, q) => q.a[0] - p.a[0]), half = Math.ceil(list.length / 2), mid = (box[0] + box[2]) / 2
      let right = list.filter(q => q.a[0] >= mid), leftL = list.filter(q => q.a[0] < mid); while (right.length > half + 1) leftL.unshift(right.pop()); while (leftL.length > half + 1) right.push(leftL.shift())
      for (const [l, x] of [[leftL, cx0 + R + 2 * k], [right, cx1 - R - 1 * k]]) {
        l.sort((p, q) => p.a[1] - q.a[1]); const gap = Math.min(2 * R + 2 * k, (ay1 - ay0 - 2 * R) / Math.max(1, l.length - 1)); l.forEach((q, i) => { q.y = Math.max(q.a[1], i ? l[i - 1].y + gap : ay0 + R) }); for (let i = l.length - 1, top = ay1 - R; i >= 0; i--) { l[i].y = Math.min(l[i].y, top); top = l[i].y - gap }
        // Swap neighbours whose lines would cross
        for (let pass = 0; pass < l.length; pass++) for (let i = 0; i + 1 < l.length; i++) if (cutX([x, l[i].y, ...l[i].a], [x, l[i + 1].y, ...l[i + 1].a])) { [l[i].y, l[i + 1].y] = [l[i + 1].y, l[i].y]; [l[i], l[i + 1]] = [l[i + 1], l[i]] }
        for (const q of l) { const dx = q.a[0] - x, dy = q.a[1] - q.y, D = Math.hypot(dx, dy) || 1; d.line(q.behind ? 'hidden' : 'lead', x + dx / D * R, q.y + dy / D * R, ...q.a); if (!q.behind) d.poly('lead', Array.from({ length: 10 }, (_, i) => [q.a[0] + 0.55 * k * Math.cos(i * TAU / 10), q.a[1] + 0.55 * k * Math.sin(i * TAU / 10)]).flat(), { fill: true, close: true }); d.disc('balloon', x, q.y, R, q.n, R * 1.12, q.p.name) }
      }
    }
  }
  busy.push([ix0 - 3 * k, 0, W, H], [cx0 - 3 * k, 0, W, M + tb + 2 * k])
  // ---------- hole callouts, each in the nearest clear spot ----------
  if (solo) for (const v of ['top', 'right', 'front']) {
    const f = map(v), bx = B[v]
    for (const c of F[v].call) {
      if (round && !c.hole && Math.abs(c.r * 2 - size[0]) < 0.02) continue
      const z = 3.2 * k, lh = z * 1.28, tw = Math.max(...c.lines.map(t => textWidth(t, z))), th = lh * c.lines.length, shelf = 3 * k; let best = null
      const spots = []; for (let y = bx[1] - 26 * k; y <= bx[3] + 26 * k; y += 3 * k) for (const g of [5, 9, 14, 20, 28, 38, 50]) spots.push([bx[2] + g * k, y, 1], [bx[0] - g * k, y, -1])
      for (let x = bx[0] - 10 * k; x <= bx[2] + 10 * k; x += 4 * k) for (const g of [6, 11, 17, 24]) spots.push([x, bx[3] + g * k, 1], [x, bx[1] - g * k, 1], [x, bx[3] + g * k, -1], [x, bx[1] - g * k, -1])
      for (const [ex, ey, dir] of spots) {
        const tx = dir > 0 ? ex + shelf : ex - shelf - tw, r = [Math.min(tx - 1.5 * k, ex - 2 * k), ey - th / 2 - 0.6 * k, Math.max(tx + tw + 1.5 * k, ex + 2 * k), ey + th / 2 + 0.6 * k]
        if (r[0] < x0 || r[2] > ix0 - 2 * k || r[1] < M + 3 * k || r[3] > H - M - 3 * k || busy.some(q => rectHit(r, q, 0.6 * k)) || walls.some(q => segHit(q, r))) continue
        for (const at of c.at) {
          const [x, y] = f(...at), D = Math.hypot(ex - x, ey - y); if (D < c.r * s + 2 * k) continue
          const p = [x + (ex - x) / D * c.r * s, y + (ey - y) / D * c.r * s, ex, ey], score = D + (leaders.some(q => cutX(p, q)) ? 400 : 0) + busy.reduce((n, q) => n + (q !== bx && segHit(p, q) ? 120 : 0), 0) + walls.reduce((n, q) => n + (cutX(p, q) ? 14 : 0), 0) + (Math.min(Math.abs(ex - x), Math.abs(ey - y)) < 1.5 * k ? 12 : 0)
          if (!best || score < best.score) best = { score, p, r, tx, ex, ey, dir }
        }
      }
      if (!best) continue
      const { p, r, tx, ex, ey, dir } = best, D = Math.hypot(p[2] - p[0], p[3] - p[1]) || 1; d.line('dim', ...p); d.line('dim', ex, ey, ex + dir * (shelf - 1 * k), ey); arrow(d, 'dim', p[0], p[1], (p[0] - p[2]) / D, (p[1] - p[3]) / D, k)
      c.lines.forEach((t, i) => d.text('dim', dir > 0 ? tx : tx + tw, ey + th / 2 - lh * (i + 1) + (lh - z * cap) / 2 + 0.1 * k, t, { size: z, anchor: dir > 0 ? 'start' : 'end' })); busy.push(r); leaders.push(p); walls.push([p[0], p[1], p[2], p[3]])
    }
  }
  if (Object.values(V.views).some(v => v.approx)) d.text('text', x0, H - M - 6 * k, 'Hidden lines could not be worked out for every view, so some show all edges.', { size: 2.6 * k, soft: true })
  // ---------- border with zone marks ----------
  d.poly('frame', [M, M, W - M, M, W - M, H - M, M, H - M], { close: true }); const nx = sheet === 'A3' ? 8 : 6, ny = sheet === 'A3' ? 6 : 4, z = 2.6 * k
  for (let i = 0; i < nx; i++) { const x = M + (W - 2 * M) * (i + 0.5) / nx; for (const y of [M / 2, H - M / 2]) d.text('zone', x, y - z * cap / 2, i + 1, { size: z, anchor: 'middle' }); if (i) for (const [a, b] of [[M * 0.35, M], [H - M, H - M * 0.35]]) d.line('zone', M + (W - 2 * M) * i / nx, a, M + (W - 2 * M) * i / nx, b) }
  for (let i = 0; i < ny; i++) { const y = M + (H - 2 * M) * (i + 0.5) / ny; for (const x of [M / 2, W - M / 2]) d.text('zone', x, y - z * cap / 2, 'ABCDEFGH'[ny - 1 - i], { size: z, anchor: 'middle' }); if (i) for (const [a, b] of [[M * 0.35, M], [W - M, W - M * 0.35]]) d.line('zone', a, M + (H - 2 * M) * i / ny, b, M + (H - 2 * M) * i / ny) }
  return { w: W, h: H, k, scale: s, items: d.items, name: design.name || 'Untitled', part: solo ? V.parts[0].name : null, label: `${design.name || 'Untitled'}, ${solo ? V.parts[0].name : 'assembly'}: front, top and right views with an isometric, scale ${scaleName(s)}. Overall ${size.map(mm).join(' by ')} mm.` }
}

// ---------- how each layer looks ----------
// [line width mm, dash, blueprint colour, print colour]
const STYLE = {
  visible: [0.42, null, '#ffffff', '#000000'], smooth: [0.15, null, '#8ea6f2', '#808080'], hidden: [0.2, [2.4, 1.1], '#a9bbff', '#555555'], centre: [0.15, [6, 1.2, 1.2, 1.2], '#ffc64d', '#333333'],
  dim: [0.17, null, '#ffffff', '#000000'], lead: [0.17, null, '#ffc64d', '#000000'], balloon: [0.25, null, '#ffb000', '#000000'], text: [0, null, '#ffffff', '#000000'], frame: [0.6, null, '#ffffff', '#000000'], frame2: [0.28, null, '#ffffff', '#000000'], thin: [0.12, null, '#6f8bf0', '#999999'], zone: [0.15, null, '#a9bbff', '#555555'],
}
const ORDER = ['thin', 'smooth', 'hidden', 'centre', 'visible', 'dim', 'lead', 'frame2', 'frame', 'zone', 'text', 'balloon'], PAPER = '#1238c9', NS = 'http://www.w3.org/2000/svg'
const n2 = v => +v.toFixed(3), esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]).replace(/[\u0000-\u001f]/g, '')
const cached = new WeakMap(), sheetOf = o => { const key = [o.sheet, o.material, o.date && +new Date(o.date), o.design?.name].join('|'), had = cached.get(o.views); if (had?.key === key) return had.sheet; const sheet = layout(o); cached.set(o.views, { key, sheet }); return sheet }

export function toSVG(opts) { // the sheet as SVG text. print: black on white
  const S = sheetOf(opts), ink = opts.print ? 3 : 2, y = v => n2(S.h - v), out = []
  for (const layer of ORDER) {
    const [w, dash, ...c] = STYLE[layer], col = c[ink - 2], mine = S.items.filter(i => i.layer === layer); if (!mine.length) continue
    let open = '', solid = '', rest = ''
    for (const i of mine) {
      if (i.t === 'line') open += `M${n2(i.p[0])} ${y(i.p[1])}L${n2(i.p[2])} ${y(i.p[3])}`
      else if (i.t === 'arc') { const [cx, cy, r, a, b] = i.c, P = q => `${n2(cx + r * Math.cos(q))} ${y(cy + r * Math.sin(q))}`; open += b - a > TAU - 1e-3 ? `M${P(0)}A${n2(r)} ${n2(r)} 0 1 0 ${P(Math.PI)}A${n2(r)} ${n2(r)} 0 1 0 ${P(0)}` : `M${P(a)}A${n2(r)} ${n2(r)} 0 ${b - a > Math.PI ? 1 : 0} 0 ${P(b)}` }
      else if (i.t === 'poly') { let q = ''; for (let j = 0; j < i.p.length; j += 2) q += (j ? 'L' : 'M') + n2(i.p[j]) + ' ' + y(i.p[j + 1]); q += i.close || i.fill ? 'Z' : ''; if (i.fill) solid += q; else open += q }
      else if (i.t === 'text') rest += `<text x="${n2(i.x)}" y="${y(i.y)}" font-size="${n2(i.size)}"${i.anchor === 'start' ? '' : ` text-anchor="${i.anchor}"`}${i.bold ? ' font-weight="650"' : ''}${i.soft ? ' opacity=".72"' : ''}${i.rot ? ` transform="rotate(-90 ${n2(i.x)} ${y(i.y)})"` : ''}${i.part ? ` data-part="${esc(i.part)}"` : ''}>${esc(i.s)}</text>`
      else rest += `<g data-part="${esc(i.part)}"><circle cx="${n2(i.x)}" cy="${y(i.y)}" r="${n2(i.r)}" fill="${opts.print ? '#fff' : col}" stroke="${opts.print ? '#000' : 'none'}" stroke-width=".3"/><text x="${n2(i.x)}" y="${y(i.y - i.size * cap / 2)}" text-anchor="middle" font-size="${n2(i.size)}" font-weight="700" fill="${opts.print ? '#000' : '#0a1330'}">${esc(i.s)}</text></g>`
    }
    out.push(`<g data-layer="${layer}" fill="${col}" stroke="none">${open ? `<path d="${open}" fill="none" stroke="${col}" stroke-width="${n2(w * S.k ** 0.7)}"${dash ? ` stroke-dasharray="${dash.map(q => q * S.k).join(' ')}"` : ''} stroke-linecap="${dash ? 'butt' : 'round'}" stroke-linejoin="round"/>` : ''}${solid ? `<path d="${solid}"/>` : ''}${rest}</g>`)
  }
  let grid = ''; if (!opts.print) { let a = '', b = ''; for (let x = 5; x < S.w; x += 5) x % 25 ? a += `M${x} 0V${S.h}` : b += `M${x} 0V${S.h}`; for (let q = 5; q < S.h; q += 5) q % 25 ? a += `M0 ${q}H${S.w}` : b += `M0 ${q}H${S.w}`; grid = `<path d="${a}" stroke="#fff" stroke-opacity=".045" stroke-width=".12" fill="none"/><path d="${b}" stroke="#fff" stroke-opacity=".09" stroke-width=".14" fill="none"/>` }
  return `<svg xmlns="${NS}" viewBox="0 0 ${S.w} ${S.h}" width="${S.w}mm" height="${S.h}mm" role="img" aria-label="${esc(S.label)}" font-family="Archivo, Helvetica, Arial, sans-serif"><rect width="${S.w}" height="${S.h}" fill="${opts.print ? '#fff' : PAPER}"/>${grid}${out.join('')}</svg>`
}
/** opts as for layout(), plus print and onPart(name). A live element for the page. */
export function drawingSheet(opts) {
  const t = document.createElement('template'); t.innerHTML = toSVG(opts); const e = t.content.firstElementChild
  e.removeAttribute('width'); e.removeAttribute('height'); e.style.cssText = 'display:block;width:100%;height:auto;stroke:none;touch-action:manipulation'
  if (opts.onPart) e.querySelectorAll('[data-part]').forEach(g => { g.style.cursor = 'pointer'; g.onclick = () => opts.onPart(g.dataset.part) })
  return e
}
export const toSVGBlob = opts => new Blob([toSVG(opts)], { type: 'image/svg+xml' })

// ---------- DXF R12 ----------
// Drawn at true size: the front, top and right views measure 1:1 in CAD, and the sheet around them is scaled to match.
export function toDXF(opts) {
  const S = sheetOf(opts), k = 1 / S.scale, out = [], g = (...a) => { for (let i = 0; i < a.length; i += 2) out.push(String(a[i]).padStart(3), typeof a[i + 1] === 'number' && !Number.isInteger(a[i + 1]) ? a[i + 1].toFixed(5).replace(/0+$/, '').replace(/\.$/, '.0') : String(a[i + 1])) }
  const NAME = { visible: 'VISIBLE', smooth: 'TANGENT', hidden: 'HIDDEN', centre: 'CENTER', dim: 'DIMENSION', lead: 'PARTS', balloon: 'PARTS', text: 'TITLE', frame: 'TITLE', frame2: 'TITLE', thin: 'TITLE', zone: 'TITLE' }, LAYERS = [['0', 7, 'CONTINUOUS'], ['VISIBLE', 7, 'CONTINUOUS'], ['TANGENT', 9, 'CONTINUOUS'], ['HIDDEN', 5, 'HIDDEN'], ['CENTER', 1, 'CENTER'], ['DIMENSION', 3, 'CONTINUOUS'], ['PARTS', 30, 'CONTINUOUS'], ['TITLE', 7, 'CONTINUOUS']]
  const words = s => s.replace(/Ø/g, '%%c').replace(/°/g, '%%d').replace(/×/g, 'x').normalize('NFKD').replace(/[^\x20-\x7e]/g, ''), f = v => v * k + 0
  g(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSBASE', 10, 0.0, 20, 0.0, 30, 0.0, 9, '$EXTMIN', 10, 0.0, 20, 0.0, 30, 0.0, 9, '$EXTMAX', 10, f(S.w), 20, f(S.h), 30, 0.0, 9, '$LTSCALE', 40, k * S.k, 0, 'ENDSEC')
  g(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LTYPE', 70, 3)
  for (const [n, t, p] of [['CONTINUOUS', 'Solid line', []], ['HIDDEN', 'Hidden __ __ __', [2.4, -1.1]], ['CENTER', 'Center ____ _ ____', [6, -1.2, 1.2, -1.2]]]) { g(0, 'LTYPE', 2, n, 70, 0, 3, t, 72, 65, 73, p.length, 40, p.reduce((a, b) => a + Math.abs(b), 0)); p.forEach(q => g(49, q)) }
  g(0, 'ENDTAB', 0, 'TABLE', 2, 'LAYER', 70, LAYERS.length); for (const [n, c, t] of LAYERS) g(0, 'LAYER', 2, n, 70, 0, 62, c, 6, t)
  g(0, 'ENDTAB', 0, 'TABLE', 2, 'STYLE', 70, 1, 0, 'STYLE', 2, 'STANDARD', 70, 0, 40, 0.0, 41, 1.0, 50, 0.0, 71, 0, 42, 2.5, 3, 'txt', 4, '', 0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'BLOCKS', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES')
  const text = (layer, i, s, x, y, size, anchor, rot) => { const t = words(s); if (!t.trim()) return; g(0, 'TEXT', 8, layer, 10, f(x), 20, f(y), 30, 0.0, 40, f(size * cap), 1, t); if (rot) g(50, 90.0); g(7, 'STANDARD'); if (anchor !== 'start') g(72, anchor === 'middle' ? 1 : 2, 11, f(x), 21, f(y), 31, 0.0) }
  for (const i of S.items) {
    const L = NAME[i.layer], D = 180 / Math.PI
    if (i.t === 'line') g(0, 'LINE', 8, L, 10, f(i.p[0]), 20, f(i.p[1]), 30, 0.0, 11, f(i.p[2]), 21, f(i.p[3]), 31, 0.0)
    else if (i.t === 'arc') { const [x, y, r, a, b] = i.c; if (b - a > TAU - 1e-3) g(0, 'CIRCLE', 8, L, 10, f(x), 20, f(y), 30, 0.0, 40, f(r)); else g(0, 'ARC', 8, L, 10, f(x), 20, f(y), 30, 0.0, 40, f(r), 50, ((a * D) % 360 + 360) % 360, 51, ((b * D) % 360 + 360) % 360) }
    else if (i.t === 'poly' && i.fill && i.p.length === 6) g(0, 'SOLID', 8, L, 10, f(i.p[0]), 20, f(i.p[1]), 30, 0.0, 11, f(i.p[2]), 21, f(i.p[3]), 31, 0.0, 12, f(i.p[4]), 22, f(i.p[5]), 32, 0.0, 13, f(i.p[4]), 23, f(i.p[5]), 33, 0.0)
    else if (i.t === 'poly') { g(0, 'POLYLINE', 8, L, 66, 1, 10, 0.0, 20, 0.0, 30, 0.0, 70, i.close || i.fill ? 1 : 0); for (let j = 0; j < i.p.length; j += 2) g(0, 'VERTEX', 8, L, 10, f(i.p[j]), 20, f(i.p[j + 1]), 30, 0.0); g(0, 'SEQEND', 8, L) }
    else if (i.t === 'text') text(L, i, i.s, i.x, i.y, i.size, i.anchor, i.rot)
    else { g(0, 'CIRCLE', 8, L, 10, f(i.x), 20, f(i.y), 30, 0.0, 40, f(i.r)); text(L, i, i.s, i.x, i.y - i.size * cap / 2, i.size, 'middle') }
  }
  g(0, 'ENDSEC', 0, 'EOF'); return out.join('\r\n') + '\r\n'
}
export const toDXFBlob = opts => new Blob([toDXF(opts)], { type: 'image/vnd.dxf' })

// ---------- PDF ----------
/** Real vector PDF at paper size, as bytes. Black on white unless print is false. */
export function toPDF(opts) {
  const S = sheetOf(opts), print = opts.print !== false, U = 72 / 25.4, rgb = c => [1, 3, 5].map(i => n2(parseInt(c.slice(i, i + 2), 16) / 255)).join(' '), out = [], p = (...a) => out.push(a.join(' ')), q = (x, y) => `${n2(x)} ${n2(y)}`
  const chars = s => { let o = ''; for (const c of String(s).normalize('NFC')) { const n = c.charCodeAt(0), l = n < 256 ? c : c.normalize('NFKD').replace(/[^\x20-\x7e]/g, '') || '?'; o += /[()\\]/.test(l) ? '\\' + l : n >= 160 && n < 256 ? '\\' + n.toString(8).padStart(3, '0') : l } return o }
  p(n2(U), 0, 0, n2(U), 0, 0, 'cm 1 J 1 j'); if (!print) { p(rgb(PAPER), 'rg 0 0', S.w, S.h, 're f') }
  const curve = ([x, y, r, a, b]) => { const n = Math.max(1, Math.ceil((b - a) / (Math.PI / 2) - 1e-6)), st = (b - a) / n, h = 4 / 3 * Math.tan(st / 4) * r; p(q(x + r * Math.cos(a), y + r * Math.sin(a)), 'm'); for (let i = 0; i < n; i++) { const u = a + st * i, v = u + st; p(q(x + r * Math.cos(u) - h * Math.sin(u), y + r * Math.sin(u) + h * Math.cos(u)), q(x + r * Math.cos(v) + h * Math.sin(v), y + r * Math.sin(v) - h * Math.cos(v)), q(x + r * Math.cos(v), y + r * Math.sin(v)), 'c') } }
  const words = (s, x, y, size, anchor, bold, rot) => { const w = [...String(s)].reduce((n, c) => n + (c === 'Ø' ? 778 : c === '×' ? 584 : c === '°' ? 400 : (HV[c.charCodeAt(0) - 32] ?? 556)), 0) * size / 1000 * (bold ? 1.045 : 1), off = anchor === 'middle' ? w / 2 : anchor === 'end' ? w : 0; p('BT /' + (bold ? 'F2' : 'F1'), n2(size), 'Tf', rot ? `0 1 -1 0 ${q(x, y - off)}` : `1 0 0 1 ${q(x - off, y)}`, `Tm (${chars(s)}) Tj ET`) }
  for (const layer of ORDER) {
    const [w, dash, blue, black] = STYLE[layer], c = rgb(print ? black : blue), mine = S.items.filter(i => i.layer === layer); if (!mine.length) continue
    p(c, 'RG', c, 'rg', n2((w || 0.1) * S.k ** 0.7), 'w', dash ? `[${dash.map(v => n2(v * S.k)).join(' ')}] 0 d 0 J` : '[] 0 d 1 J')
    for (const i of mine) {
      if (i.t === 'line') p(q(i.p[0], i.p[1]), 'm', q(i.p[2], i.p[3]), 'l S')
      else if (i.t === 'arc') { curve(i.c); p('S') }
      else if (i.t === 'poly') { for (let j = 0; j < i.p.length; j += 2) p(q(i.p[j], i.p[j + 1]), j ? 'l' : 'm'); p(i.fill ? 'h f' : i.close ? 's' : 'S') }
      else if (i.t === 'text') words(i.s, i.x, i.y, i.size, i.anchor, i.bold, i.rot)
      else { p(print ? '1 1 1 rg' : rgb(blue) + ' rg'); curve([i.x, i.y, i.r, 0, TAU]); p(print ? 'b' : 'f', print ? '0 0 0 rg' : rgb('#0a1330') + ' rg'); words(i.s, i.x, i.y - i.size * cap / 2, i.size, 'middle', true); p(c, 'rg') }
    }
  }
  const bytes = s => Uint8Array.from(s, c => c.charCodeAt(0) & 255), body = zlibSync(bytes(out.join('\n')), { level: 6 }), parts = [], at = []; let len = 0; const add = b => { b = typeof b === 'string' ? bytes(b) : b; parts.push(b); len += b.length }, obj = (n, s) => { at[n] = len; add(`${n} 0 obj\n${s}\nendobj\n`) }
  add('%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n'); obj(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>'); obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n2(S.w * U)} ${n2(S.h * U)}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>`)
  at[4] = len; add(`4 0 obj\n<< /Length ${body.length} /Filter /FlateDecode >>\nstream\n`); add(body); add('\nendstream\nendobj\n')
  obj(5, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'); obj(6, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'); obj(7, `<< /Title (${chars(S.part ? `${S.name}, ${S.part}` : S.name)}) /Producer (Caddy) >>`)
  const x = len; add(`xref\n0 8\n0000000000 65535 f \n${at.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 8 /Root 1 0 R /Info 7 0 R >>\nstartxref\n${x}\n%%EOF\n`)
  const all = new Uint8Array(len); let o = 0; for (const b of parts) { all.set(b, o); o += b.length } return all
}
export const toPDFBlob = opts => new Blob([toPDF(opts)], { type: 'application/pdf' })

/** Drag, wheel and pinch to look closely at any SVG that has a viewBox. Double tap resets. Returns {zoom(factor), reset()}. */
export function panZoom(svg, { max = 14 } = {}) {
  const [X, Y, W, H] = svg.getAttribute('viewBox').split(/[\s,]+/).map(Number), at = new Map(); let v = [X, Y, W, H], moved = 0, last = 0
  const show = () => { v[2] = Math.min(W, Math.max(W / max, v[2])); v[3] = v[2] * H / W; v[0] = Math.min(X + W - v[2], Math.max(X, v[0])); v[1] = Math.min(Y + H - v[3], Math.max(Y, v[1])); svg.setAttribute('viewBox', v.map(n2).join(' ')) }
  const pt = (x, y) => { const b = svg.getBoundingClientRect(); return [(x - b.left) / b.width, (y - b.top) / b.height, b] }, zoom = (f, x = 0.5, y = 0.5) => { const w = Math.min(W, Math.max(W / max, v[2] / f)), h = w * H / W; v[0] += (v[2] - w) * x; v[1] += (v[3] - h) * y; v[2] = w; show() }, reset = () => { v = [X, Y, W, H]; show() }
  svg.style.touchAction = 'none'; svg.style.cursor = 'grab'
  svg.addEventListener('wheel', e => { e.preventDefault(); const [x, y] = pt(e.clientX, e.clientY); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), x, y) }, { passive: false })
  svg.addEventListener('pointerdown', e => { at.set(e.pointerId, [e.clientX, e.clientY]); if (at.size === 1) moved = 0 })
  svg.addEventListener('pointermove', e => {
    const was = at.get(e.pointerId); if (!was) return; const now = [e.clientX, e.clientY], b = svg.getBoundingClientRect()
    if (at.size === 2) { const o = [...at.entries()].find(([k]) => k !== e.pointerId)[1], d0 = Math.hypot(was[0] - o[0], was[1] - o[1]), d1 = Math.hypot(now[0] - o[0], now[1] - o[1]), [x, y] = pt((now[0] + o[0]) / 2, (now[1] + o[1]) / 2); if (d0 > 8) zoom(d1 / d0, x, y) }
    v[0] -= (now[0] - was[0]) / b.width * v[2] / at.size; v[1] -= (now[1] - was[1]) / b.height * v[3] / at.size; moved += Math.abs(now[0] - was[0]) + Math.abs(now[1] - was[1]); if (moved > 6 && !svg.hasPointerCapture(e.pointerId)) try { svg.setPointerCapture(e.pointerId) } catch { /* gone */ } at.set(e.pointerId, now); show()
  })
  const up = e => { if (!at.delete(e.pointerId)) return; if (e.type === 'pointerup' && moved < 6 && !at.size) { if (e.timeStamp - last < 320) { v[2] < W * 0.98 ? reset() : zoom(3, ...pt(e.clientX, e.clientY)); last = 0 } else last = e.timeStamp } }
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up); svg.addEventListener('click', e => { if (moved > 6) { e.stopPropagation(); e.preventDefault() } }, true)
  return { zoom, reset }
}
