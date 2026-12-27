import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
const at = p => fileURLToPath(new URL(p, import.meta.url))
export default defineConfig({
  base: './', resolve: { alias: { 'visi-core': at('./node_modules/visi-react/dist/core') } }, worker: { format: 'es' },
  server: { proxy: { '^/api/agent$': 'http://127.0.0.1:8787' } },
  build: { target: 'es2022', assetsInlineLimit: 2048, rollupOptions: { input: { index: at('./index.html'), studio: at('./studio.html') } } },
})
