// Shows Cloudflare's "are you a person" check and resolves with its token. Only used when the server asks for it.
import { turnstileSiteKey } from '../config.js'
let ready
const script = () => ready ??= new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.onload = ok; s.onerror = () => { ready = null; no(Error('The person check could not load. Check your connection or ad blocker.')) }; document.head.append(s) })
export async function human() {
  if (!turnstileSiteKey) throw Error('The person check is switched on but not set up yet.')
  await script(); const box = document.createElement('div'); box.style.cssText = 'position:fixed;z-index:9;inset:auto 0 100px;display:grid;place-items:center'; document.body.append(box)
  try { return await new Promise((ok, no) => window.turnstile.render(box, { sitekey: turnstileSiteKey, callback: ok, 'error-callback': () => no(Error('That check did not go through. Please try again.')) })) } finally { box.remove() }
}
