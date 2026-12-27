// Which model does which job, and what it costs. This is the one file to edit to change quality or price.
// Shared by the server and the page (the page needs route() and classify()), so never put a key here.
//
// Prices are US dollars per million tokens, checked 2026-12-27 against platform.claude.com/docs.
// `out` includes the model's private thinking. `write` is the price of storing the prompt in the cache for `cacheTtl`.
export const TIERS = {
  small: { provider: 'anthropic', model: 'claude-haiku-5-5', in: 0.10, out: 0.50, cached: 0.01, effort: 'low' },
  main: { provider: 'anthropic', model: 'claude-sonnet-5-6', in: 2, out: 10, cached: 0.10, effort: 'medium' },
  best: { provider: 'anthropic', model: 'claude-opus-5-6', in: 4, out: 20, cached: 0.20, effort: 'medium' },
}
export const POWERS = ['saver', 'auto', 'max']
export const SEARCH_USD = 0.01 // Anthropic web search, per search

// The most a reply may write, thinking included. Real designs use far less; this only stops runaways.
export const MAX_TOKENS = { new: 20000, edit: 14000, tiny: 4000, memory: 2000, parts: 6000 }

const SHAPE_WORDS = /\b(add|remove|delete|hole|slot|pocket|round|curve|shape|redesign|instead|mount|hinge|gear|lid|vent|leg|handle|motor|split|join|attach|move|rotate|flip|fix|broken|better|cooler|why|how|what|explain|print|fit|stronger|hollow|pattern|text|engrave|logo)s?\b/i
const TINY = /\b(rename|call (it|this)|colou?r|label|title|make (it|the \w+) (black|white|red|blue|green|yellow|orange|grey|gray|purple|pink))\b|\b(set|change|make|increase|decrease|raise|lower)\b[^.]{0,50}\d/i
const MEMORY = /^\s*(please\s+)?(remember|forget|note)\b(?!.*\b(design|build|draw)\b)/i
const FRESH = /^\s*(please\s+|can you\s+|could you\s+|i want( you)? to\s+|let'?s\s+)?(design|build|create|make|model|draw)\s+(me\s+|us\s+)?(an?|some|new|another)\b/i
const HARD = /\b(robots?|arm|drone|quadcopter|gearbox|planetary|engine|transmission|differential|linkage|mechanism|walker|walking|legs|gripper|articulat\w+|foldable|folding|collapsible|suspension|printer|cnc|automat\w+|clock|escapement|servos?|motors?|geneva|cam|crank|steering|exoskeleton|vehicle|rc car|camera slider|gimbal|telescop\w+)\b/gi

/** What kind of job a message is: 'new' | 'edit' | 'tiny' | 'memory'. Ordinary chat counts as 'edit' (or 'new'), which runs on main. */
export function classify(text, hasDesign, images = 0) {
  text = String(text || '')
  if (!images && text.length < 220 && MEMORY.test(text)) return 'memory'
  if (!hasDesign || FRESH.test(text)) return 'new'
  if (!images && text.length < 90 && TINY.test(text) && !SHAPE_WORDS.test(text)) return 'tiny'
  return 'edit'
}
/** Briefs with several mechanisms, lots of detail or many reference photos go straight to the best model. */
export function isComplex(text, images = 0) {
  text = String(text || '')
  return text.length > 600 || images > 2 || new Set((text.match(HARD) || []).map(w => w.toLowerCase())).size >= 2
}
/**
 * Picks a tier. attempt 0 = first try, 1 = first repair (same tier), 2 = second repair (best).
 * saver never picks best by itself; max uses best for every design and shape change.
 */
export function route({ kind = 'new', power = 'auto', attempt = 0, complex = false } = {}) {
  let tier = 'main'
  if (kind === 'tiny' || kind === 'memory') tier = 'small'
  else if (kind === 'parts') return 'main'
  else if (power === 'max' || (kind === 'new' && complex)) tier = 'best'
  if (attempt >= 2) tier = 'best'
  return power === 'saver' && tier === 'best' ? 'main' : tier
}

const price = v => { const n = Number(v); return v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? n : null }
/**
 * Applies overrides such as CADDY_MAIN="openai-compatible|https://api.deepseek.com/v1|model-name|0.15|0.60|0.007|DEEPSEEK_KEY"
 * Order: provider|base url|model|in|out|cached|name of the variable holding the key. Leave the url empty for Anthropic.
 */
export function tierConfig(name, env = {}) {
  const d = TIERS[name]; if (!d) throw Error(`Unknown tier ${name}`)
  const own = `CADDY_${name.toUpperCase()}`, ttl = env.CADDY_CACHE_TTL === '5m' ? '5m' : '1h'
  let t = { ...d, name, base: 'https://api.anthropic.com/v1', keyEnv: 'ANTHROPIC_API_KEY' }
  if (env[own]) {
    const [provider, base, model, i, o, c, keyEnv] = env[own].split('|').map(s => s.trim())
    if (!['anthropic', 'openai-compatible'].includes(provider) || !model) throw Error(`${own} should look like provider|url|model|in|out|cached`)
    if (provider !== 'anthropic' && !base) throw Error(`${own} needs a url`)
    if (base && !/^https:\/\//.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(base)) throw Error(`${own} needs an https url`)
    const pi = price(i), po = price(o); if (pi === null || po === null) throw Error(`${own} needs prices, or the daily budget cannot work`)
    t = { name, provider, model, in: pi, out: po, cached: price(c) ?? pi, effort: provider === 'anthropic' && /-5(-|$)/.test(model) ? d.effort : undefined, // older models may reject it
       base: (base || t.base).replace(/\/+$/, ''), keyEnv: keyEnv || (provider === 'anthropic' ? 'ANTHROPIC_API_KEY' : `${own}_KEY`) }
  }
  // Anthropic charges extra to write the cache: 1.25x for five minutes, 2x for an hour. Others charge the normal price.
  t.cacheTtl = ttl; t.write = t.provider === 'anthropic' ? t.in * (ttl === '1h' ? 2 : 1.25) : t.in
  return t
}
export const costOf = (t, u) => ((u.in || 0) * t.in + (u.write || 0) * t.write + (u.cached || 0) * t.cached + (u.out || 0) * t.out) / 1e6 + (u.searches || 0) * SEARCH_USD

// Vercel turns every file in /api into a web address. This one has nothing to say.
export const config = { runtime: 'edge' }
export default () => new Response('Not found', { status: 404 })
