// Splits dist/ into two Claude artifacts (studio and landing page). node tools/preview.mjs <studioUrl> <landingUrl>
import fs from 'node:fs'; import path from 'node:path'
const [studio = './index.html', landing = './index.html'] = process.argv.slice(2), D = 'dist', read = f => fs.readFileSync(path.join(D, f), 'utf8')
const refs = (f, seen = new Set()) => { if (seen.has(f) || !fs.existsSync(path.join(D, f))) return seen; seen.add(f); if (/\.(js|css|html)$/.test(f)) for (const m of read(f).matchAll(/[\w./-]+\.(?:js|css|wasm|webp|jpg|woff2)/g)) for (const b of [path.dirname(f), '.', 'assets']) { const q = path.normalize(path.join(b, m[0])); if (!q.startsWith('..') && fs.existsSync(path.join(D, q))) { refs(q, seen); break } } return seen }
for (const [name, page, fix] of [['studio', 'studio.html', s => s.replaceAll('./index.html', landing)], ['landing', 'index.html', s => s.replaceAll('./studio.html', studio)]]) {
  const out = `preview/${name}`; fs.rmSync(out, { recursive: true, force: true })
  for (const f of refs(page)) { if (name === 'landing' && /worker|wasm|studio/.test(f)) continue; if (/fonts/.test(f)) continue; const to = path.join(out, f === page ? 'index.html' : f); fs.mkdirSync(path.dirname(to), { recursive: true }); f.endsWith('.css') ? fs.writeFileSync(to, read(f).replace(/url\([^)]*archivo\.woff2[^)]*\)/g, `url(data:font/woff2;base64,${fs.readFileSync('public/fonts/archivo.woff2').toString('base64')})`)) : f === page || (name === 'landing' && f.endsWith('.js')) ? fs.writeFileSync(to, fix(read(f))) : fs.copyFileSync(path.join(D, f), to) }
}
