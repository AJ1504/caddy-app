// Any element with data-glass gets real glass drawn behind it by the renderer.
// data-glass="clear" (toolbars), "" (panels) or "dense" (long reading).
const KIND = { clear: { tint: .12, frost: 2.6 }, '': { tint: .34, frost: 4 }, dense: { tint: .62, frost: 4.6 } }
export function glassRects(canvas) {
  const o = canvas.getBoundingClientRect(), out = []
  for (const e of document.querySelectorAll('[data-glass]')) {
    if (e.closest('[hidden]')) continue; const b = e.getBoundingClientRect(); if (b.width < 4 || b.height < 4 || b.bottom < o.top || b.top > o.bottom) continue
    const c = getComputedStyle(e), a = +c.opacity * (+c.getPropertyValue('--glass-a') || 1); if (a < .02 || c.visibility === 'hidden') continue
    out.push({ x: b.left - o.left, y: b.top - o.top, w: b.width, h: b.height, r: parseFloat(c.borderTopLeftRadius) || 0, a, ...KIND[e.dataset.glass] })
  }
  return out
}
