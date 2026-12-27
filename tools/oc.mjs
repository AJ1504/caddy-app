import { createRequire } from 'node:module'; import fs from 'node:fs'
const require = createRequire(import.meta.url)
const js = require.resolve('replicad-opencascadejs')
globalThis.require ??= require
export async function boot() {
  const init = (await import('replicad-opencascadejs')).default
  const core = await import('../src/kernel/core.js')
  core.setOC(await init({ print() {}, printErr() {}, wasmBinary: fs.readFileSync(require.resolve('replicad-opencascadejs/wasm')) }))
  return core
}
