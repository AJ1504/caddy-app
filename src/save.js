// Hands a file to the person: a normal download on the web, Claude's save dialog inside a Claude artifact.
export async function save(blob, name) {
  let use; try { use = window.claude?.use } catch {}
  if (use) { const d = await window.claude.use('downloads'); if (!d) throw Error('Saving files is not available in this view.'); return d.save({ filename: name, data: blob }) }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2e4)
}
export const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'caddy'
export async function zip(files) { const { zipSync } = await import('fflate'); const o = {}; for (const f of files) o[f.name] = new Uint8Array(await f.blob.arrayBuffer()); return new Blob([zipSync(o)], { type: 'application/zip' }) }
