// The scroll film: one eased scroll value drives camera, parts, captions, labels and the dimension.
import { createScene, M4 } from '../gl.js'
const $ = s => document.querySelector(s), clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t
const ease = (s, a, b) => { const t = clamp((s - a) / (b - a)); return t * t * t * (t * (6 * t - 15) + 10) }

// Where people read, in screens of scroll. The camera only moves between these.
const HOLD = [[0, 0.35], [1.1, 1.75], [2.7, 3.75], [4.5, 5.85], [7.1, 9]]
const AX = [-20, 8.6], R0 = 23, BIG = 60, RUN = 250
// name, side, anchor inside the part's box, label
const TAGS = [
  ['Lid', 1, [.93, .8, .8]], ['Motor driver', 1, [.8, .9, .8]], ['Battery', 1, [.9, .8, .9]], ['Sonar eyes', 1, [.95, .8, .5]], ['Nose skid', 1, [.8, .5, .3]],
  ['Controller', -1, [.2, .2, .8]], ['Deck', -1, [.1, .1, 1]], ['Right motor', -1, [.3, .5, .8], 'Motor'], ['Tray', -1, [.22, 0, .96]], ['Right wheel', -1, [.5, 0, .85], 'Wheel'], ['Right tyre', -1, [.2, 0, .1], 'Tyre'],
]

export function film({ parts }) {
  const canvas = $('#gl'), stage = $('#stage'), S = createScene(canvas)
  if (!S) throw Error('no WebGL2')
  const still = matchMedia('(prefers-reduced-motion: reduce)'), caps = [...document.querySelectorAll('.cap')]
  const leads = $('#leads'), dim = $('#dim'), dimt = $('#dimt'), range = $('#wheel'), read = $('#wheelv')

  // The skid gets a longer neck as the wheels grow, so its straight part and its round tip are drawn separately.
  const skid = parts.find(p => p.name === 'Nose skid'), CUT = -7.41
  const half = (top) => { const keep = z => top ? z > CUT : z <= CUT, i = [], e = []
    for (let k = 0; k < skid.i.length; k += 3) if (keep((skid.v[skid.i[k] * 3 + 2] + skid.v[skid.i[k + 1] * 3 + 2] + skid.v[skid.i[k + 2] * 3 + 2]) / 3)) i.push(skid.i[k], skid.i[k + 1], skid.i[k + 2])
    for (let k = 0; k < skid.e.length; k += 6) if (keep((skid.e[k + 2] + skid.e[k + 5]) / 2)) e.push(...skid.e.subarray(k, k + 6))
    return { ...skid, name: top ? 'Neck' : 'Nose skid', i: new Uint16Array(i), e: new Float32Array(e) } }
  const none = new Float32Array(0), sheet = (name, e) => ({ name, v: none, n: none, i: new Uint16Array(0), e: new Float32Array(e) })
  const grid = [], frame = [], line = (o, a, b) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 40); for (let i = 0; i < n; i++) o.push(mix(a[0], b[0], i / n), mix(a[1], b[1], i / n), 0, mix(a[0], b[0], (i + 1) / n), mix(a[1], b[1], (i + 1) / n), 0) }
  const X0 = -680, X1 = 640, Y0 = -240, Y1 = 760
  for (let x = X0; x <= X1; x += 40) line(grid, [x, Y0], [x, Y1])
  for (let y = Y0; y <= Y1; y += 40) line(grid, [X0, y], [X1, y])
  for (const m of [0, 12]) { const a = X0 - m, b = X1 + m, c = Y0 - m, d = Y1 + m; line(frame, [a, c], [b, c]); line(frame, [b, c], [b, d]); line(frame, [b, d], [a, d]); line(frame, [a, d], [a, c]) }
  S.setParts([...parts.filter(p => p !== skid), half(true), half(false), sheet('Grid', grid), sheet('Frame', frame)])
  const by = Object.fromEntries(S.parts.map(p => [p.name, p])), solid = S.parts.slice(0, -2)
  for (const n of ['Grid', 'Frame']) by[n].st.solid = false
  for (const p of solid) { p.full = p.lines; p.rank = clamp((p.box.min[2] + 14) / 60) }

  const tags = TAGS.map(([n, side, at, label]) => { const el = document.createElement('span'), p = by[n]; el.innerHTML = `${label || n}<i>${p.kind === 'bought' ? 'you buy' : 'you print'}</i>`; el.style.textAlign = side < 0 ? 'left' : 'right'; $('#tags').append(el)
    return { el, p, side, at: at.map((f, i) => mix(p.box.min[i], p.box.max[i], f)) } })

  let W = 1, H = 1, tall = false, keys = [], s = -1, wheel = 46, user = null, userAt = 0, drawn = still.matches ? 1 : 0, raf = 0, last = 0, seen = true

  // Every part's matrix for scroll value s and a wheel diameter.
  function pose(s, wh) {
    const open = ease(s, 1.85, 2.65) * (1 - ease(s, 3.85, 4.4)), run = RUN * ease(s, 5.95, 7.05), r = wh / 2, k = r / R0
    const spread = tall ? [.42, .55, 2] : [1.15, 1, 1.5], up = r - AX[1] + open * (tall ? 90 : 66)
    for (const p of solid) {
      const e = (p.name === 'Neck' ? by['Nose skid'] : p).explode, o = clamp(open * 1.35 - .35 * (1 - p.rank)), q = o * o * (3 - 2 * o)
      let m = M4.move(run + e[0] * spread[0] * q, e[1] * spread[1] * q, up + e[2] * spread[2] * q)
      if (/wheel|tyre/.test(p.name)) m = M4.mul(M4.mul(m, M4.spin([0, 1, 0], run / r, [AX[0], 0, AX[1]])), M4.mul(M4.move(AX[0], 0, AX[1]), M4.mul(M4.scale(k, 1, k), M4.move(-AX[0], 0, -AX[1]))))
      if (p.name === 'Neck') m = M4.mul(m, M4.scale(1, 1, (r - AX[1] - 7) / (R0 - AX[1] - 7)))
      if (p.name === 'Nose skid') m = M4.mul(m, M4.move(0, 0, R0 - r))
      p.st.m = m
      const f = ease(s, .45 + p.rank * .3, .8 + p.rank * .3); p.st.fill = mix(.09, 1, f); p.st.ink = mix(.95, .5, f)
    }
    return open
  }
  // Camera that fits the current pose into a rectangle of the stage, in CSS pixels.
  function frameIn(yaw, pitch, box, list = solid) {
    const P = []; for (const p of list) for (let c = 0; c < 8; c++) P.push(M4.apply(p.st.m, [0, 1, 2].map(i => (c >> i & 1 ? p.box.max : p.box.min)[i])))
    const target = [0, 1, 2].map(i => (Math.min(...P.map(q => q[i])) + Math.max(...P.map(q => q[i]))) / 2), cam = { yaw, pitch, target, fov: .42, shift: [0, 0], dist: 100 }
    const span = d => { cam.dist = d; S.cam = cam; const VP = S.matrices()[0], q = P.map(a => M4.apply(VP, a)), x = q.map(a => a[0] / a[3]), y = q.map(a => a[1] / a[3]); return [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)] }
    let a = 180, b = 6000; for (let i = 0; i < 22; i++) { const d = Math.sqrt(a * b), q = span(d); (q[1] - q[0]) / 2 * W > box.w || (q[3] - q[2]) / 2 * H > box.h ? a = d : b = d }
    const q = span(b); cam.shift = [(box.x + box.w / 2) / W * 2 - 1 - (q[0] + q[1]) / 2, 1 - (box.y + box.h / 2) / H * 2 - (q[2] + q[3]) / 2]
    cam.px = { x0: (q[0] + cam.shift[0] + 1) / 2 * W, x1: (q[1] + cam.shift[0] + 1) / 2 * W }
    return cam
  }
  // Free space next to a caption, measured from the real text, so words and subject can't collide.
  function free(i, m) {
    const c = caps[i].firstElementChild; c.style.transform = 'none'
    const o = stage.getBoundingClientRect(), r = c.getBoundingClientRect(), x0 = r.left - o.left, x1 = r.right - o.left, y0 = r.top - o.top, y1 = r.bottom - o.top
    const T = 76, B = H - m.b, L = m.l, Rr = W - m.r
    if (tall) return y0 < H * .4 ? { x: L, y: y1 + m.g, w: Rr - L, h: Math.max(120, B - y1 - m.g) } : { x: L, y: T, w: Rr - L, h: Math.max(120, y0 - m.g - T) }
    return x0 < W * .3 ? { x: x1 + m.g + L, y: T, w: Rr - x1 - m.g - L, h: B - T } : { x: L, y: T, w: x0 - m.g - L, h: B - T }
  }
  function layout() {
    S.size(); W = canvas.clientWidth; H = canvas.clientHeight; tall = W <= H
    $('#ink').setAttribute('viewBox', `0 0 ${W} ${H}`)
    const e = Math.max(16, W * .035), m = { l: e, r: e, b: tall ? 28 : 40, g: tall ? 24 : 48 }
    const at = (i, s, wh, yaw, pitch, mm = m, list) => { pose(s, wh); return frameIn(yaw, pitch, free(i, mm), list) }
    const tw = tall ? 92 : 122
    keys = [
      at(0, 0, 46, -.62, .38), at(1, 1.4, 46, -1.02, .5),
      at(2, 3.2, 46, tall ? -1.02 : -.72, .3, { ...m, l: (tall ? 16 : 0) + tw, r: e + tw, g: tall ? 16 : 24 }),
      at(3, 5.8, BIG, -1.42, .13, { ...m, l: e + (tall ? 90 : 158), r: tall ? 40 : e }), at(4, 9, BIG, -.84, .36),
    ]
    const cx = keys[2].px; tags.x = tall ? [16, W - 16] : [Math.max(cx.x0 - 26 - tw + 14, 0), Math.min(cx.x1 + 12 + tw, W - 16)]
    pose(3.2, 46); S.cam = keys[2]; S.VP = S.matrices()[0]
    for (const t of tags) { t.y = S.project(t.at, t.p).y; t.w = t.el.offsetWidth; t.h = t.el.offsetHeight }
    tags.sort((a, b) => a.y - b.y)
  }
  function camera(s) {
    let i = 0; while (i < 4 && s > HOLD[i + 1][0]) i++
    if (i === 4) return keys[4]
    const a = keys[i], b = keys[i + 1], t = i === 3 ? ease(s, 5.95, 6.85) : ease(s, HOLD[i][1], HOLD[i + 1][0]), v = k => mix(a[k], b[k], t), w = k => a[k].map((x, j) => mix(x, b[k][j], t))
    return { yaw: v('yaw'), pitch: v('pitch'), dist: a.dist * (b.dist / a.dist) ** t, target: w('target'), shift: w('shift'), fov: .42 }
  }
  const pt = p => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`

  function draw() {
    const open = pose(s, wheel); S.cam = camera(s)
    const n = drawn >= 1 ? 1 : 1 - (1 - drawn) ** 2
    for (const p of solid) p.lines = Math.round(p.full * n)
    by.Grid.st.ink = .13 * n; by.Frame.st.ink = .3 * n
    S.draw()
    caps.forEach((c, i) => {
      const [a, b] = HOLD[i], o = (i ? clamp((s - a + .12) / .16) : 1) * (i < 4 ? 1 - clamp((s - b) / .16) : 1)
      c.style.opacity = o; c.style.visibility = o > .01 ? 'visible' : 'hidden'; c.classList.toggle('on', o > .5); c.classList.toggle('off', o <= .5)
      c.firstElementChild.style.transform = still.matches ? 'none' : `translateY(${((1 - o) * (s < a ? 26 : -26)).toFixed(1)}px)`
    })
    // Labels follow their parts.
    const show = clamp((s - 2.45) / .25) * (1 - clamp((s - 3.75) / .15)); let d = ''
    $('#tags').style.opacity = leads.style.opacity = show
    if (show > .01) for (const side of [-1, 1]) {
      const l = tags.filter(t => t.side === side); l.forEach(t => { t.q = S.project(t.at, t.p); t.ly = t.q.y })
      for (let k = 0; k < 12; k++) for (let i = 1; i < l.length; i++) { const gap = (l[i].h + l[i - 1].h) / 2 + (tall ? 6 : 8) - (l[i].ly - l[i - 1].ly); if (gap > 0) l[i].ly += gap / 2, l[i - 1].ly -= gap / 2 }
      for (const t of l) {
        const x = side < 0 ? tags.x[0] : tags.x[1] - t.w, ix = side < 0 ? x + t.w + 7 : x - 7, ex = ix - side * 12
        t.el.style.transform = `translate(${x.toFixed(1)}px,${(t.ly - 10).toFixed(1)}px)`
        const c = { x: mix(ex, t.q.x, show), y: mix(t.ly, t.q.y, show) }
        d += `M${pt({ x: ix, y: t.ly })}L${pt({ x: ex, y: t.ly })}L${pt(c)}m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0`
      }
    }
    leads.setAttribute('d', d)
    // The wheel's dimension line, measured from the wheel that is on screen.
    const w = by['Right tyre'], dw = clamp((s - 4.35) / .2) * (1 - clamp((s - 5.8) / .12)); dim.style.opacity = dimt.style.opacity = dw
    if (dw > .01) {
      const p = (x, z) => S.project([x, w.box.min[1], z], w), t0 = p(AX[0], AX[1] + R0), b0 = p(AX[0], AX[1] - R0), x = Math.min(p(AX[0] - R0, AX[1]).x, S.project([-44, -33, 20], by.Tray).x) - (tall ? 14 : 26)
      const A = tall ? 7 : 10
      dim.setAttribute('d', `M${pt(t0)}H${(x - 8).toFixed(1)}M${pt(b0)}H${(x - 8).toFixed(1)}M${x} ${t0.y}V${b0.y}M${x - A * .45} ${t0.y + A}L${x} ${t0.y}L${x + A * .45} ${t0.y + A}M${x - A * .45} ${b0.y - A}L${x} ${b0.y}L${x + A * .45} ${b0.y - A}`)
      dimt.setAttribute('x', x - 12); dimt.setAttribute('y', (t0.y + b0.y) / 2 + 9); dimt.textContent = Math.round(wheel) + ' mm'
      read.textContent = Math.round(wheel) + ' mm'; if (user == null) range.value = Math.round(wheel)
    }
  }
  function tick(now) {
    raf = 0; const dt = Math.max(0, Math.min(now - last, 60)) || 16; last = now
    const goal = Math.max(0, -film_.getBoundingClientRect().top / H), k = still.matches ? 1 : 1 - Math.exp(-dt / 120)
    s = s < 0 ? goal : Math.abs(goal - s) < 4e-4 ? goal : s + (goal - s) * k
    if (user != null && Math.abs(s - userAt) > .08) user = null
    const wg = user ?? mix(46, BIG, ease(s, 4.65, 5.55)); wheel = Math.abs(wg - wheel) < .02 || still.matches ? wg : wheel + (wg - wheel) * (1 - Math.exp(-dt / 50))
    if (drawn < 1) drawn = Math.min(1, drawn + dt / 1500)
    draw(); if (s !== goal || wheel !== wg || drawn < 1) kick()
  }
  const film_ = $('#film'), kick = () => { if (!raf && seen && !document.hidden) { raf = requestAnimationFrame(tick) } }
  const wake = () => { if (!raf) last = performance.now(); kick() }
  addEventListener('scroll', wake, { passive: true }); document.addEventListener('visibilitychange', wake)
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake() }).observe(stage)
  new ResizeObserver(() => { layout(); wake() }).observe(stage)
  range.addEventListener('input', () => { user = +range.value; userAt = s; wake() })
  canvas.addEventListener('webglcontextlost', e => e.preventDefault()); canvas.addEventListener('webglcontextrestored', () => location.reload())
  document.fonts?.ready.then(() => { layout(); wake() })
  layout(); wake()
}
