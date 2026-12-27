// Keeps the finished shape of the last design in this browser, so it is on screen before the CAD engine has loaded.
const key = d => d.code + JSON.stringify(d.params.map(p => p.value))
const db = () => new Promise((ok, no) => { const r = indexedDB.open('caddy', 1); r.onupgradeneeded = () => r.result.createObjectStore('last'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
const use = async (how, f) => { const d = await db(); try { return await new Promise((ok, no) => { const r = f(d.transaction('last', how).objectStore('last')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) }) } finally { d.close() } }
let t
export const keepLast = (d, out) => { clearTimeout(t); t = setTimeout(() => use('readwrite', s => s.put({ key: key(d), parts: out.parts, motion: out.motion }, 'design')).catch(() => {}), 1500) }
export const getLast = async d => { try { const r = await use('readonly', s => s.get('design')); return r?.key === key(d) ? r : null } catch { return null } }
