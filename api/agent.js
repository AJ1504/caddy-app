// Caddy's only server code: keeps the key secret, picks the model, streams the answer, and stops runaway bills.
// POST JSON in, server-sent events out: {t:'text',d} {t:'parts',items} {t:'usage',model,in,out,cached,usd} {t:'error',code,message} {t:'end'}
import { systemPrompt, composeTurn, composeParts, PARTS_SYSTEM } from '../shared/prompt.js'
import { looseJson, keepReal } from '../shared/protocol.js'
import { classify, isComplex, route, tierConfig, costOf, MAX_TOKENS, POWERS } from '../shared/models.js'

export const config = { runtime: 'edge' }

const MAX_BODY = 4_000_000, MAX_IMAGES = 3, MAX_IMAGE = 1_400_000 // characters of base64, about 1 MB
const MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const DEADLINE = 280_000 // Vercel ends an edge stream at 300 s; finish first, with a readable message

class Problem extends Error { constructor(code, message, status = 400) { super(message); this.code = code; this.status = status } }
const wait = ms => new Promise(r => setTimeout(r, ms))
const hex = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('')

// ---------- counters ----------
// Spending limits only hold if every server shares one counter, so in production the AI stays off until Upstash is set up
// (see .env.example), and it pauses if Upstash stops answering. In-memory counters are for local work only.
function memoryStore(now) {
  const m = new Map(), live = k => { const e = m.get(k); if (e && e.until > now()) return e; m.delete(k); return null }
  return {
    durable: false,
    async incr(k, by, ttl) { if (m.size > 5000) for (const q of [...m.keys()]) live(q); const e = live(k) || { v: 0, until: now() + ttl * 1000 }; e.v += by; m.set(k, e); return e.v },
    async get(k) { return live(k)?.v ?? null }, async set(k, v, ttl) { m.set(k, { v, until: now() + ttl * 1000 }) },
  }
}
function upstash(url, token, fetch) {
  const run = async cmds => {
    const r = await fetch(`${url.replace(/\/+$/, '')}/pipeline`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(cmds), signal: AbortSignal.timeout(3000) })
    if (!r.ok) throw Error(`store ${r.status}`)
    const out = await r.json(); if (!Array.isArray(out) || out.some(x => x.error)) throw Error('store refused'); return out.map(x => x.result)
  }
  // Counting must work or the request stops: no counter, no spending. The answer cache may fail quietly.
  const strict = f => async (...a) => { try { const v = await f(...a); if (typeof v === 'number' && !Number.isFinite(v)) throw Error('bad number'); return v } catch (e) { console.error('Caddy store:', e.message); throw new Problem('paused', 'Caddy is taking a short break. Sliders, tests and exports still work.', 503) } }
  const soft = f => async (...a) => { try { return await f(...a) } catch (e) { console.error('Caddy store:', e.message); return null } }
  return {
    durable: true,
    incr: strict(async (k, by, ttl) => Number((await run([['INCRBYFLOAT', k, String(by)], ['EXPIRE', k, String(ttl)]]))[0])),
    get: soft(async k => (await run([['GET', k]]))[0]), set: soft(async (k, v, ttl) => { await run([['SET', k, String(v), 'EX', String(ttl)]]) }),
  }
}

// ---------- reading requests ----------
async function readBody(req) {
  if (Number(req.headers.get('content-length')) > MAX_BODY) throw new Problem('too_big', 'That is too much to send at once. Use fewer or smaller pictures.', 413)
  if (!req.body) throw new Problem('bad_request', 'The request was empty.')
  const rd = req.body.getReader(), parts = []; let n = 0
  for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > MAX_BODY) { rd.cancel().catch(() => {}); throw new Problem('too_big', 'That is too much to send at once. Use fewer or smaller pictures.', 413) } parts.push(value) }
  const all = new Uint8Array(n); let i = 0; for (const p of parts) { all.set(p, i); i += p.length }
  let b; try { b = JSON.parse(new TextDecoder().decode(all)) } catch { b = null }
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Problem('bad_request', 'The request could not be read.')
  return b
}
// Stops other websites from spending your key through their visitors' browsers. A script can fake these headers,
// which is why the rate limit and the daily budget exist as well.
function checkOrigin(req, env) {
  const origin = req.headers.get('origin'), hosts = [new URL(req.url).host, req.headers.get('x-forwarded-host'), req.headers.get('host')].filter(Boolean)
  let o; try { o = new URL(origin) } catch { throw new Problem('forbidden', 'Caddy only answers its own website.', 403) }
  if (hosts.includes(o.host)) return
  if ((env.CADDY_ALLOWED_ORIGINS || '').split(',').map(s => s.trim().replace(/\/+$/, '')).includes(o.origin)) return
  throw new Problem('forbidden', 'Caddy only answers its own website.', 403)
}
// One home or phone usually holds a whole IPv6 /64, so count that as one visitor.
export function visitor(ip) {
  ip = String(ip || '').split(',')[0].trim().toLowerCase(); if (!ip.includes(':')) return ip || 'unknown'
  const v4 = ip.match(/:((?:\d+\.){3}\d+)$/); if (v4) return v4[1]
  const [a, b] = ip.split('::'), l = a ? a.split(':') : [], r = b ? b.split(':') : [], full = b === undefined ? l : [...l, ...Array(Math.max(0, 8 - l.length - r.length)).fill('0'), ...r]
  return full.slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':') + '::/64'
}
// Optional "are you a person" check (Cloudflare Turnstile). Passing it once is good for a day.
async function checkHuman(req, env, fetch, S, who, token) {
  if (!env.TURNSTILE_SECRET) return; const k = `caddy:h:${who}`; if (await S.get(k)) return
  if (typeof token !== 'string' || !token || token.length > 3000) throw new Problem('human', 'Please confirm you are a person first.', 401)
  let ok = false; try { const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token }), signal: AbortSignal.timeout(5000) }); ok = (await r.json()).success === true } catch { /* counts as not passed */ }
  if (!ok) throw new Problem('human', 'That check did not go through. Please try again.', 401); await S.set(k, '1', 86400)
}
const text = (v, n) => typeof v === 'string' ? v.slice(0, n) : ''
const design = d => d && typeof d === 'object' && typeof d.code === 'string' && d.code ? d : null
function readTurn(b) {
  if (typeof b.text === 'string' && b.text.length > 4000) throw new Problem('too_big', 'That message is too long. Keep it under 4,000 characters.', 413)
  const images = b.images === undefined ? [] : b.images
  if (!Array.isArray(images) || images.length > MAX_IMAGES) throw new Problem('too_big', `Send at most ${MAX_IMAGES} pictures.`, 413)
  for (const m of images) {
    if (!MIMES.includes(m?.mime)) throw new Problem('bad_image', 'Pictures must be JPEG, PNG, WebP or GIF.')
    if (typeof m.b64 !== 'string' || !m.b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(m.b64)) throw new Problem('bad_image', 'One of the pictures could not be read.')
    if (m.b64.length > MAX_IMAGE) throw new Problem('too_big', 'One of the pictures is too large. Keep each under 1 MB.', 413)
  }
  const t = {
    text: text(b.text, 4000).trim(), persona: text(b.persona, 20), memory: text(b.memory, 3000), images,
    history: (Array.isArray(b.history) ? b.history : []).slice(-6).map(h => ({ role: h?.role === 'caddy' ? 'caddy' : 'user', text: text(h?.text, 400) })).filter(h => h.text),
    design: design(b.design), attempt: Math.min(2, Math.max(0, Math.trunc(Number(b.attempt)) || 0)), power: POWERS.includes(b.power) ? b.power : 'auto',
    repair: b.repair && typeof b.repair === 'object' ? { design: design(b.repair.design), error: text(b.repair.error, 2000) || 'It failed to build.' } : null,
  }
  if (!t.text && !images.length) throw new Problem('bad_request', 'Tell Caddy what you want to make.')
  if (!t.text) t.text = 'Make this.'
  if (!t.repair) t.attempt = 0
  return t
}

// ---------- providers ----------
async function* events(body) {
  const rd = body.getReader(), dec = new TextDecoder(); let buf = ''
  try {
    for (;;) {
      const { done, value } = await rd.read(); buf += done ? '\n' : dec.decode(value, { stream: true })
      const ls = buf.split(/\r?\n/); buf = ls.pop()
      for (const l of ls) if (l.startsWith('data:')) { const d = l.slice(5).trim(); if (d === '[DONE]') return; let j; try { j = JSON.parse(d) } catch { continue } yield j }
      if (done) return
    }
  } finally { rd.cancel().catch(() => {}) }
}
// Upstream error text can hold account details, so only the status number is ever used.
async function call(fetch, url, init) {
  for (let i = 0; ; i++) {
    let r; try { r = await fetch(url, init) } catch (e) { if (init.signal.aborted) throw e; r = null }
    if (r?.ok) return r
    r?.body?.cancel().catch(() => {})
    const s = r?.status || 0
    if (i === 0 && (!r || s === 429 || s >= 500)) { await wait(900); if (!init.signal.aborted) continue }
    console.error('Caddy model provider answered', s)
    if (s === 401 || s === 403) throw new Problem('not_configured', "Caddy's AI key was not accepted. The site owner needs to check it.")
    if (s === 402) throw new Problem('budget', "Caddy's AI account is out of credit.")
    if (s === 429 || s === 529) throw new Problem('busy', 'The AI is busy right now. Try again in a minute.')
    if (s === 413) throw new Problem('too_big', 'That is too much to send at once.')
    if (s >= 400 && s < 500) throw new Problem('upstream', 'The AI could not accept that request.')
    throw new Problem('upstream', 'The AI could not be reached. Try again in a moment.')
  }
}
const anthropicInit = (t, key, body, signal) => ({
  method: 'POST', signal, headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
  body: JSON.stringify({ model: t.model, ...(t.effort ? { output_config: { effort: t.effort } } : {}), ...body }),
})
const cachedSystem = (t, s) => [{ type: 'text', text: s, cache_control: t.cacheTtl === '1h' ? { type: 'ephemeral', ttl: '1h' } : { type: 'ephemeral' } }]
const addUsage = (u, x = {}) => { u.in += x.input_tokens || 0; u.write += x.cache_creation_input_tokens || 0; u.cached += x.cache_read_input_tokens || 0; u.out += x.output_tokens || 0; u.searches += x.server_tool_use?.web_search_requests || 0 }

async function* anthropic({ fetch, t, key, system, user, images, max, signal, usage }) {
  const content = [...images.map(m => ({ type: 'image', source: { type: 'base64', media_type: m.mime, data: m.b64 } })), { type: 'text', text: user }]
  const r = await call(fetch, `${t.base}/messages`, anthropicInit(t, key, { max_tokens: max, stream: true, system: cachedSystem(t, system), messages: [{ role: 'user', content }] }, signal))
  let stop = null
  for await (const e of events(r.body)) {
    if (e.type === 'message_start') { addUsage(usage, e.message?.usage); usage.out = 0 }
    else if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') yield e.delta.text
    else if (e.type === 'message_delta') { stop = e.delta?.stop_reason ?? stop; if (e.usage?.output_tokens != null) { usage.out = e.usage.output_tokens; usage.final = true } } // running total, not a step
    else if (e.type === 'error') throw e.error?.type === 'overloaded_error' ? new Problem('busy', 'The AI is busy right now. Try again in a minute.') : new Problem('upstream', 'The AI stopped part way. Try again.')
    else if (e.type === 'message_stop') break
  }
  if (stop === 'refusal') throw new Problem('refused', 'Caddy cannot help with that one.')
  if (!stop) throw new Problem('upstream', 'The connection to the AI dropped. Try again.')
  usage.stop = stop === 'max_tokens' ? 'cut' : 'done'
}
async function* openai({ fetch, t, key, system, user, images, max, signal, usage }) {
  const content = images.length ? [{ type: 'text', text: user }, ...images.map(m => ({ type: 'image_url', image_url: { url: `data:${m.mime};base64,${m.b64}` } }))] : user
  const r = await call(fetch, `${t.base}/chat/completions`, { method: 'POST', signal, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model: t.model, stream: true, stream_options: { include_usage: true }, max_tokens: max, messages: [{ role: 'system', content: system }, { role: 'user', content }] }) })
  let stop = null
  for await (const e of events(r.body)) {
    if (e.error) throw new Problem('upstream', 'The AI stopped part way. Try again.')
    const c = e.choices?.[0]; if (c?.finish_reason) stop = c.finish_reason
    if (e.usage) { const hit = e.usage.prompt_tokens_details?.cached_tokens ?? e.usage.prompt_cache_hit_tokens ?? 0; usage.cached = hit; usage.in = Math.max(0, (e.usage.prompt_tokens || 0) - hit); usage.out = e.usage.completion_tokens || 0; usage.final = true }
    if (typeof c?.delta?.content === 'string' && c.delta.content) yield c.delta.content
  }
  if (stop === 'content_filter') throw new Problem('refused', 'Caddy cannot help with that one.')
  if (!stop) throw new Problem('upstream', 'The connection to the AI dropped. Try again.')
  usage.stop = stop === 'length' ? 'cut' : 'done'
}

async function findParts({ fetch, t, key, user, signal, usage }) {
  const messages = [{ role: 'user', content: user }], sources = []; let content = []
  for (let i = 0; i < 3; i++) { // a long search can pause and ask to be continued
    const r = await call(fetch, `${t.base}/messages`, anthropicInit(t, key, { max_tokens: MAX_TOKENS.parts, system: PARTS_SYSTEM, messages, tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }] }, signal))
    const j = await r.json(); addUsage(usage, j.usage); usage.final = true
    content = Array.isArray(j.content) ? j.content : []
    for (const b of content) if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const s of b.content) if (s.type === 'web_search_result') sources.push({ url: s.url, title: s.title })
    if (j.stop_reason === 'refusal') throw new Problem('refused', 'Caddy cannot search for that.')
    if (j.stop_reason !== 'pause_turn') break
    messages.push({ role: 'assistant', content })
  }
  const all = content.filter(b => b.type === 'text').map(b => b.text).join(''), at = all.search(/\[\s*\{/)
  return keepReal(at < 0 ? [] : looseJson(all.slice(at)), sources)
}

// ---------- the endpoint ----------
export function createHandler({ env = globalThis.process?.env ?? {}, fetch = (...a) => globalThis.fetch(...a), now = Date.now, store } = {}) {
  let st = store
  const getStore = () => {
    if (st) return st
    const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL, token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN
    if (url && token) return st = upstash(url, token, fetch)
    if (env.VERCEL_ENV === 'production' && env.CADDY_ALLOW_UNSHARED_LIMITS !== 'yes') { console.error('Caddy: add Upstash before going live, spending limits cannot hold without it.'); throw new Problem('not_configured', "Caddy's AI is not switched on yet. The site owner needs to finish the setup.", 503) }
    return st = memoryStore(now)
  }
  const limit = (v, d) => { const n = Number(v); return v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? n : d }

  async function prepare(req) {
    if (req.method !== 'POST') throw new Problem('bad_request', 'Use POST.', 405)
    checkOrigin(req, env)
    const S = getStore(), who = (await hex(`${visitor(req.headers.get('x-vercel-forwarded-for') || req.headers.get('x-real-ip'))}|${env.CADDY_SALT || 'caddy'}`)).slice(0, 20), at = now()
    const slow = new Problem('slow_down', 'That is a lot of messages. Wait a minute and try again.', 429)
    if (await S.incr(`caddy:m:${who}:${Math.floor(at / 60000)}`, 1, 120) > limit(env.CADDY_PER_MINUTE, 12)) throw slow
    if (await S.incr(`caddy:d:${who}:${Math.floor(at / 864e5)}`, 1, 90000) > limit(env.CADDY_PER_DAY, 60)) throw new Problem('slow_down', 'You have reached the daily message limit. Sliders and exports still work.', 429)
    const b = await readBody(req); await checkHuman(req, env, fetch, S, who, b.human); const job = b.task === 'parts' ? { kind: 'parts' } : readTurn(b)
    if (job.kind === 'parts') {
      if (!Array.isArray(b.design?.bom) || !b.design.bom.length) throw new Problem('bad_request', 'This design has no parts to buy.')
      job.user = composeParts(b.design); job.system = PARTS_SYSTEM; job.images = []; job.tier = route({ kind: 'parts' })
    } else {
      job.kind = classify(job.text, !!job.design, job.images.length)
      job.tier = route({ kind: job.kind, power: job.power, attempt: job.attempt, complex: isComplex(job.text, job.images.length) })
      if (job.tier === 'best' && env.CADDY_BEST_MODEL === 'off') job.tier = 'main'
      job.user = composeTurn(job); job.system = systemPrompt()
    }
    try { job.t = tierConfig(job.tier, env) } catch (e) { console.error('Caddy config:', e.message); throw new Problem('not_configured', "Caddy's AI settings need fixing by the site owner.", 503) }
    if (job.kind === 'parts' && job.t.provider !== 'anthropic') throw new Problem('unsupported', 'Live part search is not available with this AI provider.', 501)
    job.key = env[job.t.keyEnv]; if (!job.key) throw new Problem('not_configured', "Caddy's AI is not switched on yet. The site owner needs to add a key.", 503)

    // The same first message from two people gets the same design, once a shared store exists. Nothing personal is in it.
    if (S.durable && job.kind === 'new' && !job.design && !job.repair && !job.images.length && !job.memory && !job.history.length)
      job.cacheKey = `caddy:r:${await hex([job.t.model, job.t.effort, job.system, job.user].join('\u0000'))}`
    if (job.cacheKey) { const hit = await S.get(job.cacheKey); if (typeof hit === 'string' && hit) return { ...job, S, hit } }

    // Reserve a likely cost now, correct it after. This keeps simultaneous requests from all slipping under the budget.
    job.max = MAX_TOKENS[job.kind]; job.day = `caddy:usd:${new Date(at).toISOString().slice(0, 10)}`
    job.reserve = costOf(job.t, { in: job.user.length / 3 + job.images.length * 1600 + (job.kind === 'parts' ? 25000 : 0), write: job.system.length / 3, out: job.max / 4, searches: job.kind === 'parts' ? 3 : 0 })
    // Nobody can use up everyone's budget: each visitor has a dollar limit of their own.
    job.mine = `caddy:mine:${who}:${new Date(at).toISOString().slice(0, 10)}`
    if (await S.incr(job.mine, job.reserve, 172800) > limit(env.CADDY_VISITOR_USD, 0.75)) { await S.incr(job.mine, -job.reserve, 172800); throw new Problem('budget', 'You have used your free AI help for today. Sliders, tests and exports still work.', 429) }
    if (await S.incr(job.day, job.reserve, 172800) > limit(env.CADDY_DAILY_USD, 5)) { await S.incr(job.day, -job.reserve, 172800); await S.incr(job.mine, -job.reserve, 172800); throw new Problem('budget', "Caddy has used up today's AI budget. Sliders and exports still work, and it resets at midnight UTC.", 429) }
    return { ...job, S }
  }

  return async function handler(req) {
    let job
    try { job = await prepare(req) } catch (e) {
      if (!(e instanceof Problem)) console.error('Caddy:', e?.name)
      return new Response(JSON.stringify({ t: 'error', code: e.code && e instanceof Problem ? e.code : 'server', message: e instanceof Problem ? e.message : 'Something went wrong on our side.' }), { status: e instanceof Problem ? e.status : 500, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
    }
    const ctl = new AbortController(), enc = new TextEncoder(); let gone = false
    const body = new ReadableStream({
      async start(c) {
        const raw = s => { if (!gone) try { c.enqueue(enc.encode(s)) } catch { gone = true } }, send = o => raw(`data: ${JSON.stringify(o)}\n\n`)
        raw(': caddy\n\n') // starts the response straight away, the model may think for a while
        const beat = setInterval(() => raw(': thinking\n\n'), 10000); let late = false
        const timer = setTimeout(() => { late = true; ctl.abort() }, DEADLINE)
        const usage = { in: 0, out: 0, cached: 0, write: 0, searches: 0, final: false, stop: null }; let full = '', cut = false
        try {
          if (job.hit) { for (let i = 0; i < job.hit.length; i += 400) send({ t: 'text', d: job.hit.slice(i, i + 400) }); send({ t: 'usage', model: job.t.model, in: 0, out: 0, cached: 0, usd: 0, replay: true }); return }
          const x = { fetch, t: job.t, key: job.key, system: job.system, user: job.user, images: job.images, max: job.max, signal: ctl.signal, usage }
          if (job.kind === 'parts') send({ t: 'parts', items: await findParts(x) })
          else for await (const d of (job.t.provider === 'anthropic' ? anthropic : openai)(x)) { full += d; send({ t: 'text', d }) }
          cut = usage.stop === 'cut'
          if (job.cacheKey && !cut && /<\/design>/i.test(full) && full.length < 60000) await job.S.set(job.cacheKey, full, 7 * 86400)
        } catch (e) {
          if (!(e instanceof Problem) && !gone && !late) console.error('Caddy stream:', e?.name)
          send(late ? { t: 'error', code: 'timeout', message: 'That took too long. Try a simpler request.' } : { t: 'error', code: e instanceof Problem ? e.code : 'upstream', message: e instanceof Problem ? e.message : 'The connection to the AI dropped. Try again.' })
        } finally {
          clearInterval(beat); clearTimeout(timer)
          if (!job.hit) {
            // Nothing came back: assume nothing was billed. Stopped part way: keep the larger of the guess and what we saw.
            const seen = usage.in + usage.cached + usage.write + usage.out > 0 || full
            const usd = usage.final ? costOf(job.t, usage) : seen || gone ? Math.max(job.reserve, costOf(job.t, { ...usage, out: full.length / 2.5 })) : 0
            if (seen) send({ t: 'usage', model: job.t.model, in: usage.in + usage.write, out: usage.out, cached: usage.cached, usd: +usd.toFixed(6) })
            await Promise.allSettled([job.S.incr(job.day, usd - job.reserve, 172800), job.S.incr(job.mine, usd - job.reserve, 172800)])
          }
          send({ t: 'end', ...(cut ? { cut: true } : {}) }); if (!gone) try { c.close() } catch { /* already closed */ }
        }
      },
      cancel() { gone = true; ctl.abort() },
    })
    return new Response(body, { headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no', 'x-content-type-options': 'nosniff' } })
  }
}
export default createHandler()
