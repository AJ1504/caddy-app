// Landing page shell. The headline and form work before any of the 3D arrives.
const $ = s => document.querySelector(s), root = document.documentElement

for (const f of document.querySelectorAll('.ask')) f.addEventListener('submit', e => {
  e.preventDefault()
  const i = f.querySelector('input'), v = i.value.trim()
  if (!v) return i.focus()
  try { sessionStorage.setItem('caddy.ask', v) } catch { /* private mode: the studio opens empty */ }
  location.href = './studio.html'
})

// Without WebGL2 (or if anything fails) the page falls back to stills and plain captions.
const plain = e => { if (e) console.warn('Caddy: showing stills instead of 3D.', e); root.classList.remove('live') }

const film = $('#film'), nav = $('#nav')
new IntersectionObserver(([e]) => nav.classList.toggle('solid', !e.isIntersecting), { rootMargin: '-72px 0px 0px' }).observe(film)

if (root.classList.contains('live')) {
  let data; const get = () => data ??= import('./hero/mesh.js').then(async m => ({ steps: m.steps, motion: m.motion, parts: await m.parts() }))
  const go = () => Promise.all([import('./hero/film.js'), get()]).then(([m, d]) => m.film(d)).catch(plain)
  // two frames: let the headline paint first
  requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(go)))
  const near = new IntersectionObserver(([e]) => { if (!e.isIntersecting) return; near.disconnect(); Promise.all([import('./hero/build.js'), get()]).then(([m, d]) => root.classList.contains('live') && m.build(d)).catch(plain) }, { rootMargin: '600px' })
  near.observe($('#build'))
} else plain()

// Caddy's face arrives when you scroll near it, and changes mood while you look.
{
  const box = $('#face'), near = new IntersectionObserver(async ([e]) => {
    if (!e.isIntersecting) return; near.disconnect()
    try {
      const { createFace } = await import('./face.js'), c = document.createElement('canvas'); c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'Caddy, a small character with glowing eyes'); box.append(c)
      const f = createFace(c), moods = ['delighted', 'curious', 'unsure', 'warm', 'startled', 'calm']; let i = 0, on = false
      const next = () => { if (on && !document.hidden) f.feel(moods[i++ % moods.length]) }
      new IntersectionObserver(([v]) => { on = v.isIntersecting; if (on) next() }).observe(box); setInterval(next, 3600); box.onclick = next
    } catch (e) { box.hidden = true }
  }, { rootMargin: '500px' }); near.observe(box)
}
