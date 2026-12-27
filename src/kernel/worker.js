// CAD worker. Boots OpenCascade, then takes away everything that could reach the network or storage, then runs designs.
// All messages use a private MessagePort, so generated code can neither read nor fake them.
import init from 'replicad-opencascadejs'
import * as core from './core.js'
import { check } from './checks.js'
import { layFlat, stlBuffer } from './print.js'
import { drawing } from './drawing.js'

const G = globalThis, later = G.setTimeout.bind(G), now = performance.now.bind(performance), Blob_ = Blob
let port = null, module = null, lastId = null, last = null, busy = 0

// The page downloads the engine and hands it over, so this worker is served with a policy that forbids all network access.
const load = async ({ wasm }) => wasm instanceof WebAssembly.Module ? wasm : WebAssembly.compile(wasm)

function lockDown() {
  const gone = ['fetch', 'fetchLater', 'XMLHttpRequest', 'XMLHttpRequestUpload', 'XMLHttpRequestEventTarget', 'WebSocket', 'WebSocketStream', 'WebTransport', 'EventSource', 'importScripts', 'indexedDB', 'IDBFactory', 'caches', 'Cache', 'CacheStorage', 'cookieStore', 'BroadcastChannel', 'MessageChannel', 'MessagePort', 'MessageEvent', 'Worker', 'SharedWorker', 'ServiceWorkerRegistration', 'navigator', 'WorkerNavigator', 'NavigatorUAData', 'StorageManager', 'postMessage', 'onmessage', 'onmessageerror', 'close', 'addEventListener', 'removeEventListener', 'dispatchEvent', 'EventTarget', 'FontFace', 'FontFaceSet', 'fonts', 'Request', 'Response', 'RTCDataChannel', 'RTCPeerConnection', 'Notification', 'PushManager', 'FileReader', 'FileReaderSync', 'FileSystemHandle', 'FileSystemFileHandle', 'FileSystemDirectoryHandle', 'webkitRequestFileSystem', 'webkitRequestFileSystemSync', 'webkitResolveLocalFileSystemURL', 'webkitResolveLocalFileSystemSyncURL', 'URL', 'webkitURL', 'location', 'WorkerLocation', 'origin', 'reportError', 'createImageBitmap', 'eval', 'setTimeout', 'setInterval', 'queueMicrotask', 'requestAnimationFrame', 'structuredClone', 'scheduler', 'trustedTypes', 'crossOriginStorage', 'serial', 'usb', 'hid', 'gpu']
  for (const name of gone) {
    for (let o = G; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) if (Object.hasOwn(o, name)) try { delete o[name] } catch { /* overridden below */ }
    try { Object.defineProperty(G, name, { value: undefined, writable: false, configurable: false }) } catch { /* not removable */ }
  }
  // The back doors to compiling code from strings: (()=>{}).constructor('...') and friends.
  for (const f of [function () {}, async function () {}, function* () {}, async function* () {}]) try { Object.defineProperty(Object.getPrototypeOf(f), 'constructor', { value: undefined, writable: false, configurable: false }) } catch { /* already locked */ }
  Object.freeze(core.kit)
  // One design must not be able to change how the next one is built or checked, for example by replacing Array.prototype.map.
  for (const o of [Math, JSON, Reflect, Array, Map, Set, Promise, String, Number, RegExp, Float32Array, Float64Array, Uint32Array]) { Object.freeze(o); if (o.prototype) Object.freeze(o.prototype) }
  Object.freeze(Object); Object.preventExtensions(Object.prototype)
}

// import() is syntax, not a global, so it can't be removed: refuse code that contains it.
const refuse = code => {
  if (typeof code !== 'string' || !code.trim()) throw Error('There is no code to build.')
  if (code.length > 200000) throw Error('The code is too long.')
  if (/\bimport\b|\beval\b/.test(code)) throw Error('Design code can only use the shape helpers. "import" and "eval" are not allowed.')
}
function build({ code, params }) {
  refuse(code)
  const r = core.run(code, params || {})
  return { parts: r.parts, motion: r.motion, sim: r.sim, warnings: r.warnings, meshes: null }
}
// Exports and checks name the design they are for, so they still work after a restart.
const current = src => { if (src.id !== lastId) { last = build(src); lastId = src.id } return last }

const jobs = {
  build({ src }) {
    const t = now(), r = build(src), meshes = r.parts.map(p => core.meshPart(p)); last = r; lastId = src.id
    return [{ parts: meshes, motion: r.motion, sim: r.sim, warnings: r.warnings, ms: Math.round(now() - t) }, meshes.flatMap(m => [m.v.buffer, m.n.buffer, m.i.buffer, m.e.buffer])]
  },
  checks({ src, bed }) {
    const r = current(src), meshes = r.meshes ??= r.parts.map(p => core.meshPart(p)), clashes = core.clashes(r.parts, meshes)
    return [check(meshes, { bed, clashes })]
  },
  drawing({ src, options }) { return [drawing(current(src).parts, options)] },
  async step({ src }) { const b = await core.step(current(src).parts); return [new Blob_([b], { type: 'application/step' })] },
  stl({ src }) { return [current(src).parts.filter(p => p.kind === 'print').map(p => ({ name: p.name, blob: new Blob_([stlBuffer(layFlat(core.meshPart(p, 0.02, 0.15)))], { type: 'model/stl' }) }))] },
}

// The first use of each engine feature is slow while the browser compiles it. Do that while nobody is waiting.
const WARM = ["return box(9,3,3).add(box(3,9,3)).cut(cyl(2,4,{at:[4,0,-.5]}),cyl(1,1))", "return box(20,20,6,{r:3}).fillet(1,'top')", "return cyl(5,6).add(box(9,3,3),box(3,9,4)).cut(cyl(2,4),slot(5,1,3,{at:[0,0,4]}))", "return box(9,9,5,{r:2}).cut(cyl(1,20,{at:[0,-9,3],axis:'Y'})).chamfer(.4,'bottom')", "return gear(1,12,4,{bore:3}).chamfer(.3,'top')", "return spin([[0,0],[4,0],[3,5],[0,5]]).and(ball(5))"]
function warm(i = 0) { if (i >= WARM.length) return; later(() => { if (busy) return warm(i); if (lastId === null) try { core.run(WARM[i], {}).parts.forEach(p => core.meshPart(p)) } catch { /* only a rehearsal */ } warm(i + 1) }, 60) }

async function onJob({ data }) {
  busy++
  try { const [value, move] = await jobs[data.op](data); port.postMessage({ n: data.n, value }, move || []) }
  catch (e) { port.postMessage({ n: data.n, error: String(e?.message || e || 'Something went wrong while building.') }) }
  busy--
}
G.onmessage = async ({ data }) => {
  if (!data?.port) return
  port = data.port; const send = port.postMessage.bind(port); port = { postMessage: send }
  try {
    module = await load(data)
    const quiet = () => {}
    core.setOC(await init({ print: quiet, printErr: quiet, instantiateWasm: (imports, done) => { WebAssembly.instantiate(module, imports).then(i => done(i, module)); return {} } }))
    lockDown()
    data.port.onmessage = onJob
    send({ ready: true, module }); if (!data.again) warm()
  } catch (e) { send({ failed: String(e?.message || e) }) }
}
