// What Caddy remembers. Lives only in this browser; the person can read and erase all of it.
const KEY = 'caddy.memory.v1', MAX = 40, LEN = 200
const PRIVATE = [
  /[^\s@]+@[^\s@]+\.[a-z]{2,}/i, // email
  /(?:\d[\s().-]*){10,}/, /\b\d{3}[-.]\d{4}\b/, /\b\d{3}-\d{2}-\d{4}\b/, // phone, card and ID numbers
  /\b(?:sk|pk|rk|ghp|gho|xox[abp]|github_pat|AKIA|AIza)[-_A-Za-z0-9]{8,}/, // keys
  /\b(?=[A-Za-z0-9_\-+/=]*\d)(?=[A-Za-z0-9_\-+/=]*[A-Za-z])[A-Za-z0-9_\-+/=]{24,}/,
  /\b(?:pass(?:word|code|phrase|wd)|api[ _-]?key|secret key|private key|access token|cvv|cvc|social security|ssn|passport|(?:credit|debit) card|bank account|iban|my pin|pin (?:code|number))\b/i,
  /\b\d+\s+\w+(?:\s\w+)?\s(?:street|st|avenue|ave|road|rd|lane|ln|drive|blvd)\b/i, // home address
  /\b(?:diagnos\w+|depress\w+|pregnan\w+|hiv|cancer|medication|therapist|religion|salary|in debt|gay|lesbian|transgender|immigration)\b/i,
]
export const looksPrivate = s => PRIVATE.some(r => r.test(String(s)))
const norm = s => s.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, ' ').replace(/\.(?=\s|$)/g, '').trim()
const words = s => new Set(norm(s).split(' ').filter(w => w.length > 2 && !['the', 'they', 'has', 'have', 'user', 'person', 'their', 'and', 'that', 'uses'].includes(w)))

/** createMemory(storage?) storage defaults to localStorage; without one it still works until the page closes. */
export function createMemory(storage) {
  if (storage === undefined) try { storage = globalThis.window?.localStorage ?? null } catch { storage = null }
  const blank = () => ({ facts: [], lastProject: null, persona: 'mentor', power: 'auto', bed: null, spent: 0 })
  let d = blank()
  try {
    const x = JSON.parse(storage?.getItem(KEY) || 'null')
    if (x && typeof x === 'object') d = { ...d, ...x, spent: Number(x.spent) || 0, facts: (Array.isArray(x.facts) ? x.facts : []).filter(f => typeof f?.text === 'string').slice(-MAX) }
  } catch { /* unreadable or blocked: start fresh */ }
  const save = () => { try { storage?.setItem(KEY, JSON.stringify(d)); return true } catch { return false } }
  const match = q => {
    let i = d.facts.findIndex(f => f.id === q); if (i >= 0) return i
    const n = norm(String(q)); if (!n) return -1
    i = d.facts.findIndex(f => norm(f.text) === n); if (i >= 0) return i
    const w = words(n); let best = -1, top = 0.6 // enough shared words to be sure which one is meant
    d.facts.forEach((f, j) => { const o = words(f.text), s = [...w].filter(x => o.has(x)).length / (w.size || 1); if (s > top) { top = s; best = j } })
    return best
  }
  return {
    list: () => d.facts.map(f => ({ ...f })),
    /** Returns the fact, or null if it was empty, already known or looks private. */
    add(text) {
      text = String(text ?? '').replace(/\s+/g, ' ').trim(); if (!text || looksPrivate(text)) return null
      text = text.slice(0, LEN); if (d.facts.some(f => norm(f.text) === norm(text))) return null
      const f = { id: Math.random().toString(36).slice(2, 10), text, at: Date.now() }
      d.facts = [...d.facts, f].slice(-MAX); save(); return { ...f }
    },
    /** By id, or by (roughly) the same words. Returns the removed fact or null. */
    remove(q) { const i = match(q); if (i < 0) return null; const [f] = d.facts.splice(i, 1); save(); return f },
    /** Erases everything, settings and last project included. */
    clear() { d = blank(); try { storage?.removeItem(KEY) } catch { /* blocked */ } },
    get lastProject() { return d.lastProject }, set lastProject(v) { d.lastProject = v ?? null; save() },
    get persona() { return d.persona }, set persona(v) { d.persona = String(v); save() },
    get power() { return d.power }, set power(v) { d.power = String(v); save() },
    /** Printer bed [x,y,z] in mm, or null for the default. */
    get bed() { return d.bed }, set bed(v) { d.bed = Array.isArray(v) && v.length === 3 && v.every(n => n > 0) ? v.map(Number) : null; save() },
    get spent() { return d.spent }, addSpent(usd) { if (usd > 0) { d.spent = +(d.spent + usd).toFixed(6); save() } return d.spent },
    asContext: () => [d.bed && `Printer bed: ${d.bed.join(' x ')} mm`, d.facts.length && 'What this person told you earlier:\n' + d.facts.map(f => `- ${f.text}`).join('\n').slice(-2700)].filter(Boolean).join('\n'),
  }
}
