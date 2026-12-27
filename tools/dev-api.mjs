// Runs api/agent.js locally for `vite` (which forwards /api to port 8787). Usage: node tools/dev-api.mjs
import http from 'node:http'; import fs from 'node:fs'; import { Readable } from 'node:stream'; import { fileURLToPath } from 'node:url'
import { createHandler } from '../api/agent.js'

export function readEnv(file) {
  let s = ''; try { s = fs.readFileSync(file, 'utf8') } catch { return {} }
  return Object.fromEntries(s.split(/\r?\n/).map(l => l.match(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/)).filter(Boolean).map(([, k, v]) => [k, v.replace(/^(['"])(.*)\1$/, '$2')]).filter(([, v]) => v !== ''))
}
export function serve({ env, port = 8787, handler = createHandler({ env }) }) {
  const server = http.createServer(async (q, r) => {
    try {
      if (new URL(q.url, 'http://x').pathname !== '/api/agent') { r.writeHead(404).end(); return }
      const post = !['GET', 'HEAD'].includes(q.method), h = new Headers(Object.entries(q.headers).filter(([, v]) => typeof v === 'string'))
      const res = await handler(new Request(`http://${q.headers.host || 'localhost'}${q.url}`, { method: q.method, headers: h, ...(post ? { body: Readable.toWeb(q), duplex: 'half' } : {}) }))
      r.writeHead(res.status, Object.fromEntries(res.headers)); const rd = res.body?.getReader()
      r.on('close', () => rd?.cancel().catch(() => {}))
      while (rd) { const { done, value } = await rd.read(); if (done) break; r.write(value) }
      r.end()
    } catch (e) { console.error(e); if (!r.headersSent) r.writeHead(500); r.end() }
  })
  return new Promise(ok => server.listen(port, '127.0.0.1', () => ok(server)))
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const env = { ...readEnv(fileURLToPath(new URL('../.env', import.meta.url))), ...process.env }
  const local = [5173, 5174, 4173].flatMap(p => [`http://localhost:${p}`, `http://127.0.0.1:${p}`]).join(',')
  env.CADDY_ALLOWED_ORIGINS = [env.CADDY_ALLOWED_ORIGINS, local].filter(Boolean).join(',') // vite's own addresses
  await serve({ env }); console.log(`Caddy API on http://127.0.0.1:8787/api/agent ${env.ANTHROPIC_API_KEY ? '' : '(no ANTHROPIC_API_KEY yet, see .env.example)'}`)
}
