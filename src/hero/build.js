// The build guide: the rover goes together one step at a time. Draws only while something moves.
import { createScene, M4 } from '../gl.js'
export function build({ parts, steps }) {
  const canvas = document.querySelector('#bench'), S = createScene(canvas, { paper: '#0b2590' }), list = document.querySelector('#steps'), bar = document.querySelector('#play')
  if (!S) throw Error('no WebGL2')
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, N = steps.length
  S.setParts(parts); S.ground = -14.4; S.cam = { yaw: -.75, pitch: .5, dist: 400, target: [2, 0, 21], fov: .42, shift: [0, 0] }
  const when = new Map(steps.flatMap((s, i) => s.add.map(n => [n, i])))
  let i = still ? N - 1 : 0, t = still ? 1 : 0, yaw = -.75, playing = !still, seen = false, raf = 0, timer = 0, last = 0
  const items = [...list.children].map((li, k) => { const b = document.createElement('button'); b.append(...li.childNodes); li.append(b); b.onclick = () => { pause(); go(k) }; return li })
  bar.hidden = false; const [back, main, next] = bar.children
  const label = () => { main.textContent = playing ? 'Pause' : i === N - 1 && t >= 1 ? 'Replay' : 'Play'; back.disabled = i === 0; next.disabled = i === N - 1; for (const b of [back, next]) b.style.opacity = b.disabled ? .45 : 1 }
  const mark = () => { items.forEach((li, k) => { li.className = k < i ? 'done' : k === i ? 'now' : ''; k === i ? li.setAttribute('aria-current', 'step') : li.removeAttribute('aria-current') }); label() }
  const pause = () => { playing = false; clearTimeout(timer) }
  const go = k => { i = Math.max(0, Math.min(N - 1, k)); t = still ? 1 : 0; clearTimeout(timer); mark(); wake() }
  back.onclick = () => { pause(); go(i - 1) }; next.onclick = () => { pause(); go(i + 1) }
  main.onclick = () => { if (playing) { pause(); label() } else { playing = true; if (i === N - 1 && t >= 1) go(0); else { label(); t < 1 ? wake() : after() } } }
  const after = () => { clearTimeout(timer); if (!playing) return; if (i === N - 1) { playing = false; return label() } timer = setTimeout(() => { if (seen && !document.hidden) go(i + 1) }, 1900) }
  function tick(now) {
    raf = 0; const dt = Math.max(0, Math.min(now - last, 60)) || 16; last = now
    t = Math.min(1, t + dt / 1300)
    const goal = -.75 - Math.sin(i / (N - 1) * Math.PI) * .45, u = 1 - (1 - t) ** 4; yaw = still ? goal : yaw + (goal - yaw) * (1 - Math.exp(-dt / 350)); S.cam.yaw = yaw
    S.cam.dist = Math.max(372, 372 / Math.min(1, canvas.clientWidth / canvas.clientHeight))
    for (const p of S.parts) {
      const w = when.get(p.name), e = p.explode, q = w < i ? 0 : 1 - u
      p.st.solid = w <= i; p.st.ink = w <= i ? .5 : .1; p.st.fill = 1; p.st.glow = w === i ? (1 - t) * .9 : 0
      p.st.m = M4.move(e[0] * q * 1.3, e[1] * q * 1.3, (e[2] + (e[2] > 0 ? 24 : 0)) * q)
    }
    S.draw(); if (t < 1 || (!still && Math.abs(goal - yaw) > .002)) kick(); if (t >= 1 && !timerFor()) { stamp = i; after(); label() }
  }
  let stamp = -1; const timerFor = () => stamp === i
  const kick = () => { if (!raf && seen && !document.hidden) raf = requestAnimationFrame(tick) }, wake = () => { stamp = t < 1 ? -1 : stamp; if (!raf) last = performance.now(); kick() }
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) { wake(); if (t >= 1) after() } }, { threshold: .25 }).observe(canvas)
  document.addEventListener('visibilitychange', () => { wake(); if (!document.hidden && t >= 1) after() })
  new ResizeObserver(wake).observe(canvas)
  mark()
}
