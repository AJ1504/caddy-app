// Downloads and compiles the CAD engine on the page, so the worker that runs AI-written code never needs the network at all.
const SIZE = 22942327 // bytes unpacked, for progress when the server doesn't say
const mime = { headers: { 'content-type': 'application/wasm' } }
export async function loadEngine(urls, tell = () => {}) {
  const report = (got, all) => tell(Math.min(0.99, got / all))
  const get = async u => { const r = await fetch(u, { credentials: 'same-origin' }); if (!r.ok) throw Error(`The CAD engine could not be downloaded (${r.status}).`); return r }
  if (urls.length === 1) {
    const r = await get(urls[0]), copy = r.clone(), len = r.headers.get('content-encoding') ? 0 : +r.headers.get('content-length')
    ;(async () => { const rd = copy.body.getReader(); let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) return; n += value.length; report(n, len || SIZE) } })().catch(() => {})
    // Passing the network response itself lets the browser keep the compiled code for the next visit.
    if (/^application\/wasm/.test(r.headers.get('content-type') || '')) return WebAssembly.compileStreaming(r)
    return WebAssembly.compile(await r.arrayBuffer())
  }
  const all = urls.map(get); all.forEach(p => p.catch(() => {})); let got = 0 // split file: fetch together, feed in order
  const body = new ReadableStream({ async start(c) { try { for (const p of all) { const rd = (await p).body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; got += value.length; report(got, SIZE); c.enqueue(value) } } c.close() } catch (e) { c.error(e) } } })
  return WebAssembly.compileStreaming(new Response(body, mime))
}
