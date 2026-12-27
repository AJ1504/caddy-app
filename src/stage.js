// The 3D view: camera, tools, animations, and the picture side of physics and stress tests.
import { createRenderer } from './render.js'
import { M4 } from './gl.js'
import { poseAt } from './kernel/motion.js'
import { POSE, layFlat } from './kernel/print.js'
import { glassRects } from './ui/glass.js'
const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2, clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v))
const NS = 'http://www.w3.org/2000/svg', sv = (t, a, txt) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (txt != null) e.textContent = txt; return e }
export function createStage(canvas, overlay, { onPick, onSpot, onMeasure, onTap, onFrame } = {}) {
  const S = createRenderer(canvas); if (!S) return null
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, HOME = { yaw: -0.78, pitch: 0.4, zoom: 1, pan: [0, 0, 0] }
  const st = { explode: 0, explodeTo: 0, section: 1, axis: 2, box: null, motion: [], moving: false, t: 0, play: null, sel: null, look: null, tool: 'select', dims: true, phys: null, slow: 1, spot: null, measure: [], insets: { l: 0, r: 0, t: 0, b: 0 }, wave: 0, marks: [], view: 'design', bed: null }
  let view = structuredClone(HOME), goal = null, dist = 300, last = 0, spin = 0, vis = true, raf = 0, hold = 0, shift = [0, 0], shiftTo = [0, 0], record = null
  const wake = ms => { if (ms) hold = Math.max(hold, performance.now() + ms); if (!raf && vis && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame) } }
  const boxOf = ps => ({ min: [0, 1, 2].map(i => Math.min(...ps.map(p => p.box.min[i]))), max: [0, 1, 2].map(i => Math.max(...ps.map(p => p.box.max[i]))) })
  const offset = p => p.explode || [0, 0, (p.box.min[2] + p.box.max[2] - st.box.min[2] - st.box.max[2]) * .7]

  function frame(now) {
    raf = 0; const dt = Math.min(now - last, 60) / 1000; last = now; let busy = now < hold
    const go = (v, to, sp) => { const n = calm ? to : v + (to - v) * (1 - Math.exp(-dt * sp)); if (Math.abs(n - to) < .001) return to; busy = true; return n }
    st.explode = go(st.explode, st.explodeTo, 7); shift = shift.map((v, i) => go(v, shiftTo[i], 9))
    if (goal) { for (const k of ['yaw', 'pitch', 'zoom']) view[k] = go(view[k], goal[k], 8); view.pan = view.pan.map((v, i) => go(v, goal.pan[i], 8)); if (view.yaw === goal.yaw && view.pitch === goal.pitch && view.zoom === goal.zoom) goal = null }
    if (st.moving) { st.t += dt * st.slow; busy = true }
    const P = st.play
    if (P) { if (P.playing) { P.time += dt; busy = true; if (P.time > P.dur) next(1, true) } else if (P.time < 1.4) { P.time += dt; busy = true } }
    if (Math.abs(spin) > .0005) { view.yaw += spin; spin *= Math.exp(-dt * 4); busy = true }
    if (P?.playing && !drag) view.yaw += dt * .12
    if (st.wave) { st.wave = Math.max(0, st.wave - dt / 1.1); busy = true }
    let pose = null, ph = st.phys
    if (ph) { ph.step(Math.min(dt, .034) * st.slow); pose = ph.pose(); S.setProps(ph.props()); if (ph.awake !== false || drag?.hand) busy = true } else if (S.props.length) S.setProps([])
    const kin = pose ? null : poseAt(st.motion, st.t), zr = st.box ? [st.box.min[2] - 1, st.box.max[2] + 1] : [0, 1]
    for (const p of S.parts) {
      let off = st.explode, shown = 1, dim = 0
      if (P?.kind === 'build') { const at = P.order.get(p.name) ?? P.steps.length - 1; if (at > P.i) shown = 0; else if (at === P.i) { const k = P.steps[P.i].add.indexOf(p.name), u = calm ? 1 : clamp((P.time - k * .22) / .95); off = 1 - ease(u); shown = clamp(u * 2.2) } else off = 0 }
      if (st.look?.length && !st.look.includes(p.name)) dim = 1
      const o = offset(p), mm = pose ? pose[p.name] : (st.moving && !P) || (P?.kind === 'use' && P.steps[P.i].moving) ? kin[p.name] : null, tr = off ? M4.move(...o.map(v => v * off)) : M4.id()
      p.st.m = mm ? off ? M4.mul(tr, mm) : mm : tr; if (st.bed) { const q = st.bed.at[p.name]; if (q) p.st.m = q; else shown = 0 }
      // a new design grows from its drawing: lines first, then solid, bottom to top
      if (st.wave) { const h = 1 - st.wave, a = ((p.box.min[2] + p.box.max[2]) / 2 - zr[0]) / (zr[1] - zr[0]); shown = clamp((h * 1.6 - a * .8) * 1.7) }
      p.st.fill = shown < 1 ? shown : go(p.st.fill, dim ? 0 : 1, 9); if (shown === 0) p.st.fill = 0
      p.st.solid = (shown > 0 || st.wave > 0) && !(dim && p.st.fill < .15); p.st.ink = st.wave ? .3 + .6 * (1 - shown) : go(p.st.ink, shown === 0 ? 0 : dim ? (S.bend || st.view === 'try' ? .1 : .3) : .26, 9)
      p.st.glow = go(p.st.glow, st.sel === p.name ? 1 : 0, 12)
    }
    if (st.box) {
      const k = st.explode, r = 1 + k * st.spread; S.cam.yaw = view.yaw; S.cam.pitch = view.pitch; S.cam.dist = dist * r * view.zoom; S.cam.shift = shift
      const c = ph ? ph.focus || [0, 0, 0] : [0, 0, 0]; S.cam.target = st.box.min.map((v, i) => (v + st.box.max[i]) / 2 + view.pan[i] + c[i] + (i === 2 ? k * st.lift : 0))
      const a = st.axis, z = st.box.min[a] + (st.box.max[a] - st.box.min[a]) * st.section; S.clip = st.section < 1 && !ph ? [0, 1, 2].map(i => +(i === a)).concat(z) : [0, 0, 0, 1e6]
      S.ground = ph ? ph.ground ?? st.box.min[2] : st.box.min[2] - k * st.drop - .05; const R = Math.hypot(...st.box.max.map((v, i) => v - st.box.min[i])); S.aoSize = clamp(R * .06, 1.5, 14); S.cell = R > 500 ? 50 : R > 45 ? 10 : 5
    }
    S.glass = record ? [] : glassRects(canvas); S.draw(); if (!record) annotate(); onFrame?.(st)
    if ((busy || !S.settled) && vis && !document.hidden) raf = requestAnimationFrame(frame)
  }

  // ---------- drawn on top: dimensions, measuring, forces ----------
  function annotate() {
    if (st.bed) { const [w, d] = st.bed.size, c = st.bed.mid, q = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, y]) => S.project([c[0] + x, c[1] + y, c[2]])); overlay.replaceChildren(sv('polygon', { points: q.map(p => `${p.x},${p.y}`).join(' '), class: 'bed' })); return }
    const out = [], line = (a, b, c = 'dl', part) => { const p = S.project(a, part), q = S.project(b, part); out.push(sv('line', { x1: p.x, y1: p.y, x2: q.x, y2: q.y, class: c })); return [p, q] }
    const label = (x, y, t, c = 'dt') => { const w = t.length * 7.7 + 16; out.push(sv('rect', { x: x - w / 2, y: y - 13, width: w, height: 26, rx: 13, class: c + 'b' }), sv('text', { x, y: y + 5, class: c }, t)) }
    const b = st.box
    if (b && st.view === 'design' && st.dims && !st.play && !st.wave && st.explode < .02 && !st.moving && st.section === 1) {
      const c = Math.cos(view.yaw) > 0 ? 1 : 0, s = Math.sin(view.yaw) > 0 ? 1 : 0, X = c ? b.max[0] : b.min[0], Y = s ? b.max[1] : b.min[1], z = b.min[2], g = Math.hypot(...b.max.map((v, i) => v - b.min[i])) * .085, ox = c ? g : -g, oy = s ? g : -g
      const dim = (p, q, off, v) => { const P2 = p.map((x, i) => x + off[i]), Q = q.map((x, i) => x + off[i]); line(p.map((x, i) => x + off[i] * .25), P2.map((x, i) => x + off[i] * .2), 'dx'); line(q.map((x, i) => x + off[i] * .25), Q.map((x, i) => x + off[i] * .2), 'dx'); const [u, w] = line(P2, Q); for (const [e, f] of [[u, w], [w, u]]) { const a = Math.atan2(f.y - e.y, f.x - e.x); out.push(sv('path', { d: `M${e.x} ${e.y}L${e.x + 9 * Math.cos(a + .32)} ${e.y + 9 * Math.sin(a + .32)}M${e.x} ${e.y}L${e.x + 9 * Math.cos(a - .32)} ${e.y + 9 * Math.sin(a - .32)}`, class: 'dl' })) } if (Math.hypot(w.x - u.x, w.y - u.y) > 46) label((u.x + w.x) / 2, (u.y + w.y) / 2, `${+v.toFixed(1)}`) }
      dim([b.min[0], Y, z], [b.max[0], Y, z], [0, oy, 0], b.max[0] - b.min[0]); dim([X, b.min[1], z], [X, b.max[1], z], [ox, 0, 0], b.max[1] - b.min[1])
      const side = [Math.cos(view.yaw + 1.2) > 0 ? b.max[0] : b.min[0], Math.sin(view.yaw + 1.2) > 0 ? b.max[1] : b.min[1]], d = [Math.cos(view.yaw + 1.5708) * g, Math.sin(view.yaw + 1.5708) * g, 0]; if (view.pitch < 1.2) dim([...side, b.min[2]], [...side, b.max[2]], d, b.max[2] - b.min[2])
    }
    for (const m of st.measure) { const p = S.project(m); out.push(sv('circle', { cx: p.x, cy: p.y, r: 5, class: 'md' })) }
    if (st.measure.length === 2) { const [p, q] = line(...st.measure, 'ml'); label((p.x + q.x) / 2, (p.y + q.y) / 2 - 20, Math.hypot(...st.measure[0].map((v, i) => v - st.measure[1][i])).toFixed(2) + ' mm', 'mt') }
    for (const m of st.marks) { // arrows and clamps for stress tests, rubber bands for physics
      const p = S.project(m.at); if (m.kind === 'hold') out.push(sv('circle', { cx: p.x, cy: p.y, r: 9, class: 'hold' }), sv('path', { d: `M${p.x - 4} ${p.y}h8M${p.x} ${p.y - 4}v8`, class: 'holdx' }))
      else { const q = S.project(m.to), a = Math.atan2(q.y - p.y, q.x - p.x), L = Math.hypot(q.x - p.x, q.y - p.y); out.push(sv('line', { x1: p.x, y1: p.y, x2: q.x, y2: q.y, class: 'fl' })); if (m.kind === 'force') out.push(sv('path', { d: `M${q.x} ${q.y}l${-14 * Math.cos(a - .42)} ${-14 * Math.sin(a - .42)}L${q.x - 14 * Math.cos(a + .42)} ${q.y - 14 * Math.sin(a + .42)}Z`, class: 'fh' })); if (m.text && L > 14) label(p.x + (p.x - q.x) * .2, p.y + (p.y - q.y) * .2 - 18, m.text, 'mt') }
    }
    if (st.spot && st.tool === 'change') { const p = S.project(st.spot.local, S.parts.find(x => x.name === st.spot.part)); out.push(sv('circle', { cx: p.x, cy: p.y, r: 15, class: 'spot' }), sv('circle', { cx: p.x, cy: p.y, r: 3.5, class: 'spotd' })) }
    overlay.replaceChildren(...out)
  }

  function layout() {
    if (!st.box) return; const w = canvas.clientWidth, h = canvas.clientHeight, n = st.insets, fw = Math.max(w - n.l - n.r, 120), fh = Math.max(h - n.t - n.b, 120)
    const r = Math.hypot(...st.box.max.map((v, i) => v - st.box.min[i])) / 2; dist = r * 1.22 / Math.sin(S.cam.fov / 2) * Math.max(h / fh, h / fw / .98); shiftTo = [((n.l + fw / 2) / w) * 2 - 1, 1 - ((n.t + fh / 2) / h) * 2]
  }
  function next(d) { const P = st.play; if (!P) return; const n = P.i + d; if (n >= P.steps.length) { P.playing = false; P.time = P.dur; P.end = true; P.on?.(P); return } P.end = false; P.i = clamp(n, 0, P.steps.length - 1); P.time = 0; enter() }
  function enter() { const P = st.play, s = P.steps[P.i]; st.look = P.kind === 'use' ? s.look || null : null; P.dur = Math.max(P.kind === 'build' ? 1.6 + (s.add?.length || 0) * .22 : 2.4, .9 + s.text.length * .052); P.on?.(P); wake() }

  // ---------- pointer ----------
  const pts = new Map(); let drag = null, gap = 0, moved = 0; canvas.style.touchAction = 'none'
  const at = e => { const b = canvas.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] }
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); drag = { pan: e.button === 2 || e.shiftKey }; moved = 0; spin = 0; gap = 0; goal = null
    if (st.phys && pts.size === 1 && !drag.pan) { const r = S.ray(...at(e)); if (st.tool === 'poke') { if (st.phys.poke(r.origin, r.dir, st.pokePower || 1)) drag.done = true } else if (st.phys.grab(r.origin, r.dir)) { drag.hand = true; canvas.classList.add('holding') } }
    if (pts.size > 1 && drag.hand) { st.phys.release(); drag.hand = false } wake()
  })
  canvas.addEventListener('pointermove', e => {
    const q = pts.get(e.pointerId); if (!q || !drag) return; const dx = e.clientX - q[0], dy = e.clientY - q[1]; pts.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy)
    if (drag.hand) { const r = S.ray(...at(e)); st.phys.drag(r.origin, r.dir); return wake() }
    if (drag.done) return
    if (pts.size === 2) { const [a, b] = [...pts.values()], g = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) view.zoom = clamp(view.zoom * gap / g, .2, 4); gap = g; pan(dx / 2, dy / 2) }
    else if (drag.pan) pan(dx, dy); else if (moved > 3) { view.yaw -= dx * .0075; view.pitch = clamp(view.pitch + dy * .0065, st.phys ? .03 : -1.2, 1.5); spin = calm ? 0 : -dx * .0025 } wake()
  })
  const pan = (dx, dy) => { const k = S.cam.dist * S.cam.fov / canvas.clientHeight, c = Math.cos(view.yaw), s = Math.sin(view.yaw), sp = Math.sin(view.pitch); view.pan[0] += (s * dx - sp * c * dy) * k; view.pan[1] += (-c * dx - sp * s * dy) * k; view.pan[2] += Math.cos(view.pitch) * dy * k }
  const up = e => {
    if (!pts.delete(e.pointerId)) return; gap = 0
    if (!pts.size) {
      if (drag?.hand) { st.phys.release(); canvas.classList.remove('holding') } else if (moved < 6 && e.type === 'pointerup' && !drag?.done) {
        const h = S.hit(...at(e))
        if (onTap?.(h)) { /* handled by the mode, e.g. stress test */ } else if (st.tool === 'measure') { if (h) { if (st.measure.length === 2) st.measure = []; st.measure.push(h.point); onMeasure?.(st.measure) } } else if (st.tool === 'change') { st.spot = h && { part: h.part.name, local: h.local, normal: h.localNormal }; api.select(h?.part.name || null); onSpot?.(st.spot) } else if (!st.phys) { api.select(h?.part.name || null); onPick?.(h?.part || null) }
      } drag = null
    } wake()
  }
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('contextmenu', e => e.preventDefault())
  canvas.addEventListener('dblclick', e => { const h = !st.phys && S.hit(...at(e)); goal = h ? { ...view, zoom: Math.max(view.zoom * .55, .2), pan: h.point.map((v, i) => v - (st.box.min[i] + st.box.max[i]) / 2) } : structuredClone(HOME); wake() })
  canvas.addEventListener('wheel', e => { e.preventDefault(); goal = null; view.zoom = clamp(view.zoom * Math.exp(e.deltaY * (e.ctrlKey ? .01 : .0012)), .2, 4); wake() }, { passive: false })
  canvas.addEventListener('keydown', e => { const k = { ArrowLeft: [.12, 0], ArrowRight: [-.12, 0], ArrowUp: [0, .1], ArrowDown: [0, -.1] }[e.key]; if (k) { view.yaw += k[0]; view.pitch = clamp(view.pitch + k[1], -1.2, 1.5) } else if (e.key === '+' || e.key === '=') view.zoom *= .9; else if (e.key === '-') view.zoom *= 1.1; else return; e.preventDefault(); wake() })
  new ResizeObserver(() => { layout(); wake() }).observe(canvas); document.addEventListener('visibilitychange', () => wake())
  new IntersectionObserver(([e]) => { vis = e.isIntersecting; wake() }).observe(canvas)

  S.onrestore = () => wake()
  const api = {
    S, st, wake,
    show(parts, motion, { keepView, reveal } = {}) {
      S.setParts(parts); st.box = boxOf(parts); st.motion = motion || []; st.measure = []; st.marks = []; st.spot = null; st.bed = null; S.bend = 0
      const ex = boxOf(parts.map(p => { const o = offset(p); return { box: { min: p.box.min.map((v, i) => v + o[i]), max: p.box.max.map((v, i) => v + o[i]) } } })), R = b => Math.hypot(...b.max.map((v, i) => v - b.min[i]))
      st.spread = Math.max(0, R(ex) / R(st.box) - 1) * .72; st.lift = (ex.min[2] + ex.max[2] - st.box.min[2] - st.box.max[2]) / 2; st.drop = Math.max(0, st.box.min[2] - ex.min[2])
      if (!keepView) { view = structuredClone(HOME); st.sel = null; st.look = null; st.explodeTo = st.explode = 0; st.section = 1 } if (reveal && !calm) st.wave = 1; layout(); wake()
    },
    insets(n) { if (Object.keys(n).every(k => st.insets[k] === n[k])) return; Object.assign(st.insets, n); layout(); wake(500) },
    explode(v) { st.explodeTo = v; wake() }, section(v, axis = st.axis) { st.section = v; st.axis = axis; wake() }, move(on) { st.moving = on; if (!on) st.t = 0; wake() },
    // Lays the printed parts flat on the printer's bed, biggest first. null puts everything back.
    bed(size) {
      if (!size) { if (st.bed) { st.bed = null; layout(); wake() } return } const [W, D] = size, mid = [(st.box.min[0] + st.box.max[0]) / 2, (st.box.min[1] + st.box.max[1]) / 2, st.box.min[2]], at = {}, gapp = 4
      const f = S.parts.filter(p => p.kind !== 'bought').map(p => ({ p, l: layFlat(p) })).sort((a, b) => b.l.size[1] - a.l.size[1]); let x = 0, y = 0, row = 0; const pos = []
      for (const { p, l } of f) { if (x + l.size[0] > W - 8 && x) { x = 0; y += row + gapp; row = 0 } pos.push([p, l, x + l.size[0] / 2, y + l.size[1] / 2]); x += l.size[0] + gapp; row = Math.max(row, l.size[1]) }
      const X = Math.max(...pos.map(q => q[2] + q[1].size[0] / 2)), Y = y + row
      for (const [p, l, px, py] of pos) { const m = POSE[p.flip] || POSE.none, v = p.v, r = [0, 1, 2].map(i => m[i * 3] * v[0] + m[i * 3 + 1] * v[1] + m[i * 3 + 2] * v[2]), o = [0, 1, 2].map(i => l.v[i] - r[i]); at[p.name] = [m[0], m[3], m[6], 0, m[1], m[4], m[7], 0, m[2], m[5], m[8], 0, o[0] + px - X / 2 + mid[0], o[1] + py - Y / 2 + mid[1], o[2] + mid[2], 1] }
      st.explodeTo = st.explode = 0; st.sel = null; st.bed = { at, size: [W, D], mid }; layout(); dist = Math.max(dist, Math.hypot(W, D) * (innerWidth < innerHeight ? 2.3 : 1.35)); wake()
    },
    tool(t) { st.tool = t; if (t !== 'measure') st.measure = []; if (t !== 'change') st.spot = null; canvas.dataset.tool = t; wake() },
    physics(p) { st.phys = p; st.moving = false; st.t = 0; if (p) { st.explodeTo = st.explode = 0; st.section = 1; view.pitch = Math.max(view.pitch, .2) } wake() },
    marks(m) { st.marks = m; wake() }, field(name, f, bend) { S.setField(name, f); S.bend = bend || 0; wake() }, bend(v) { S.bend = v; wake() },
    select(n) { st.sel = n; wake() }, look(l) { st.look = l; wake() }, home() { goal = structuredClone(HOME); wake() }, angle(yaw, pitch) { goal = { ...view, yaw, pitch }; wake() },
    play(kind, steps, on) { const order = new Map(); steps.forEach((s, i) => s.add?.forEach(n => order.set(n, i))); st.explodeTo = 0; st.explode = 0; st.section = 1; st.sel = null; st.t = 0; st.play = { kind, steps, order, i: 0, time: 0, dur: 3, playing: !calm, on }; if (kind === 'use') st.moving = true; enter() },
    step: d => { if (st.play) { st.play.playing = false; next(d) } }, jump(i) { const P = st.play; if (P) { P.playing = false; P.i = i; P.time = 0; P.end = false; enter() } },
    toggle() { const P = st.play; if (!P) return; if (P.end) { P.i = 0; P.time = 0; P.end = false; P.playing = true; enter() } else { P.playing = !P.playing; P.on?.(P) } wake() },
    stop() { st.play = null; st.look = null; st.moving = false; st.t = 0; wake() },
    where(name) { const p = S.parts.find(p => p.name === name); if (!p) return null; const q = S.project(p.box.min.map((v, i) => (v + p.box.max[i]) / 2), p), b = canvas.getBoundingClientRect(); return { x: q.x + b.left, y: q.y + b.top } },
    async record(kind, steps, title, onProgress) {
      const type = ['video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9', 'video/webm'].find(t => window.MediaRecorder?.isTypeSupported?.(t)); if (!type || !HTMLCanvasElement.prototype.captureStream) throw Error('This browser cannot record video.')
      const c = document.createElement('canvas'), W = c.width = 1080, H = c.height = 1080, x = c.getContext('2d'), rec = new MediaRecorder(c.captureStream(30), { mimeType: type, videoBitsPerSecond: 9e6 }), bits = []; rec.ondataavailable = e => bits.push(e.data)
      const old = { ...st.insets }; record = 1; Object.assign(st.insets, { l: 0, r: 0, t: 0, b: canvas.clientHeight * .16 }); layout(); shift = [...shiftTo]
      const paint = () => { const P = st.play, k = Math.max(W / canvas.width, H / canvas.height), w = canvas.width * k, h = canvas.height * k; x.drawImage(canvas, (W - w) / 2, (H - h) / 2, w, h); x.font = '620 40px Archivo,sans-serif'; const L = ['']; for (const q of (P?.steps[P.i].text || title).split(' ')) { if (x.measureText(L.at(-1) + q).width > W - 200) L.push(''); L[L.length - 1] += q + ' ' } const bh = L.length * 50 + 56; x.fillStyle = 'rgba(7,26,102,.72)'; x.beginPath(); x.roundRect(50, H - bh - 50, W - 100, bh, 38); x.fill(); x.fillStyle = '#fff'; L.forEach((l, i) => x.fillText(l, 90, H - bh - 50 + 66 + i * 50)) }
      const was = onFrame; onFrame = s => { was?.(s); paint() }
      try { rec.start(500); await new Promise((ok, no) => { const t = setTimeout(() => no(Error('Recording took too long.')), 18e4); api.play(kind, steps, P => { onProgress?.(P); if (P.end) { clearTimeout(t); setTimeout(ok, 900) } }) }); await new Promise(r => { rec.onstop = r; rec.stop() }) } finally { onFrame = was; record = null; Object.assign(st.insets, old); layout(); wake() }
      return new Blob(bits, { type: type.split(';')[0] })
    },
  }
  return api
}
