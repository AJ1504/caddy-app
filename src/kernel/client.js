// Talks to the CAD worker: loads it with progress, keeps only the latest build, and restarts it if a design hangs.
import wasmHref from 'replicad-opencascadejs/wasm?url'
import { loadEngine } from './engine-file.js'

const named = (name, message) => Object.assign(Error(message), { name })
const superseded = () => named('Superseded', 'A newer build replaced this one.')

// wasmUrl: a URL, a list of URLs (the file cut in pieces, in order), an ArrayBuffer or a WebAssembly.Module. Default: the bundled file.
// timeout: ms before a stuck job is stopped.
export function createKernel({ wasmUrl = wasmHref, timeout = 40000 } = {}) {
  const abs = u => new URL(u, typeof document === 'undefined' ? import.meta.url : document.baseURI).href
  const binary = wasmUrl instanceof ArrayBuffer || ArrayBuffer.isView(wasmUrl) || wasmUrl instanceof WebAssembly.Module
  const heard = new Set(); let seen = 0
  const progress = f => { if (f > seen) { seen = f; heard.forEach(cb => cb(f)) } }

  const engine = binary ? Promise.resolve(wasmUrl) : loadEngine([wasmUrl].flat().map(abs), f => progress(f)); engine.catch(() => {})
  let worker, port, up = false, dead = false, module = null, running = null, queue = [], n = 0, ids = 0, good = null, clock = 0, built = 0, rest = 0, fail, ok
  const ready = new Promise((a, b) => { ok = a; fail = b }); ready.catch(() => {})

  function start() {
    up = false
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    const c = new MessageChannel(); port = c.port1; port.onmessage = hear
    worker.onerror = e => { e.preventDefault?.(); if (!up) broken('The CAD engine could not start in this browser.') }
    const w = worker; engine.then(e => { if (w === worker) w.postMessage({ port: c.port2, again: !!module, wasm: module || e }, [c.port2]) }, e => { if (w === worker) broken(/could not be downloaded/.test(e?.message) ? e.message : 'The CAD engine did not load. Check your connection and reload the page.', e) })
  }
  function broken(why, cause) {
    stop(); dead = why; const e = Error(why, { cause }); fail(e)
    if (running) { running.no(e); running = null } queue.splice(0).forEach(j => j.no(e))
  }
  function stop() { clearTimeout(clock); clearTimeout(rest); worker?.terminate(); port?.close(); up = false }
  function restart() { stop(); running = null; start() }

  function hear({ data: m }) {
    if (m.progress !== undefined) return progress(m.progress)
    if (m.failed) return broken(/could not be downloaded/.test(m.failed) ? m.failed : 'The CAD engine did not load. Check your connection and reload the page.', m.failed)
    if (m.ready) { up = true; module = m.module; progress(1); ok(); return next() }
    const j = running; if (!j || m.n !== j.n) return
    clearTimeout(clock); running = null
    if (m.error) j.no(Error(m.error)); else { if (j.op === 'build' && !j.old) good = j.src; j.yes(m.value) }
    if (j.op === 'build' && ++built >= 150) rest = setTimeout(() => { if (!running && !queue.length) { built = 0; restart() } }, 5000) // OpenCascade slowly gathers memory: start fresh while idle
    next()
  }
  function next() {
    if (!up || running || !queue.length) return
    const j = running = queue.shift(); port.postMessage(j.message())
    clock = setTimeout(() => { restart(); j.no(named('Timeout', `This took longer than ${Math.round(timeout / 1000)} seconds, so it was stopped. The code may loop for ever, or the shape is too detailed.`)) }, timeout)
  }
  const add = (op, src, extra) => new Promise((yes, no) => {
    if (dead) return no(Error(dead))
    const j = { n: ++n, op, src, yes, no, message: () => ({ n: j.n, op, src: j.src || good, ...extra }) }
    clearTimeout(rest); queue.push(j); next()
  })
  const after = (op, extra) => good || running?.op === 'build' || queue.some(j => j.op === 'build') ? add(op, null, extra) : Promise.reject(Error('Build something first.'))

  start()
  return {
    ready,
    onProgress(cb) { heard.add(cb); if (seen) cb(seen); return () => heard.delete(cb) },
    // The latest build wins: older ones reject with name 'Superseded'.
    build(code, params) {
      queue = queue.filter(j => j.op !== 'build' || (j.no(superseded()), false))
      if (running?.op === 'build' && !running.old) {
        const j = running; j.old = true; j.no(superseded())
        // Normally it finishes in a moment. If it is stuck, don't make the new one wait.
        clearTimeout(clock); clock = setTimeout(() => { if (running === j) restart() }, Math.min(6000, timeout))
      }
      return add('build', { id: ++ids, code: String(code), params: JSON.parse(JSON.stringify(params || {})) })
    },
    checks: ({ bed = [220, 220, 250] } = {}) => after('checks', { bed }),
    // Engineering views with hidden lines: {parts?:[names], explode?, hidden?, views?}. See drawing.js.
    drawing: (options = {}) => after('drawing', { options }),
    step: () => after('step'),
    stl: () => after('stl'),
    dispose() { if (dead) return; broken('The CAD engine was closed.') },
  }
}
