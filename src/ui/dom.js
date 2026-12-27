export const $ = s => document.querySelector(s)
export const h = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (v != null) k === 'class' ? e.className = v : k.startsWith('on') ? e[k] = v : k in e && k !== 'list' ? e[k] = v : e.setAttribute(k, v); e.append(...kids.flat(3).filter(x => x != null && x !== false)); return e }
export const store = { get: k => { try { return JSON.parse(localStorage.getItem('caddy.' + k)) } catch { return null } }, set: (k, v) => { try { localStorage.setItem('caddy.' + k, JSON.stringify(v)) } catch {} } }
export const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 3400) }
const fill = r => r.style.setProperty('--f', (r.value - r.min) / (r.max - r.min || 1) * 100 + '%')
export function range({ value, min, max, step = 'any', label, id, on, done }) { const r = h('input', { type: 'range', id, min, max, step, 'aria-label': label, oninput: () => { fill(r); on?.(+r.value) }, onchange: () => done?.(+r.value) }); r.value = value; r.set = v => { r.value = v; fill(r) }; fill(r); return r }
// Segmented control with a pill that slides.
export function seg(el, items, now, on) {
  el.replaceChildren(...items.map(([v, t]) => h('button', { type: 'button', role: 'tab', 'aria-selected': v === now, 'data-v': v, onclick: () => { if (v === el.value) return; el.set(v); on(v) } }, t)))
  const place = anim => { const b = el.querySelector('[aria-selected=true]'); if (!b?.offsetWidth) return; el.classList.toggle('go', !!anim); el.style.setProperty('--p', b.offsetLeft + 'px'); el.style.setProperty('--w', b.offsetWidth + 'px') }
  el.value = now; el.set = v => { el.value = v; for (const b of el.children) b.setAttribute('aria-selected', b.dataset.v === String(v)); place(true) }
  el.onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; const i = items.findIndex(x => x[0] === el.value), n = items[(i + d + items.length) % items.length][0]; el.set(n); on(n); el.querySelector('[aria-selected=true]').focus() }
  new ResizeObserver(() => place()).observe(el); document.fonts?.ready.then(() => place()); return el
}
