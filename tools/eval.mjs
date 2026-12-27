// Is the AI actually good enough? Runs real briefs through the real server code and the real CAD engine, and scores them.
//   ANTHROPIC_API_KEY=... node tools/eval.mjs            all briefs, current models (costs real money, stops at --usd)
//   node tools/eval.mjs --only 3 --usd 1 --power auto    a quick look
// Writes eval-results.json. A pass means: it built, no parts collide, no print check failed, and the size is what was asked.
import fs from 'node:fs'
import { boot } from './oc.mjs'
import { createHandler } from '../api/agent.js'
import { createAgent } from '../src/agent/client.js'
import { createMemory } from '../src/agent/memory.js'
import { check } from '../src/kernel/checks.js'
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1] }
if (fs.existsSync('.env')) for (const l of fs.readFileSync('.env', 'utf8').split('\n')) { const m = l.match(/^([A-Z_]+)=(.+)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim() }
if (!process.env.ANTHROPIC_API_KEY && !process.env.CADDY_MAIN_KEY) { console.log('Add an AI key to .env first. Without one there is nothing to measure.'); process.exit(1) }
const near = (v, a, tol = .06) => Math.abs(v - a) <= Math.max(1, a * tol), size = b => [...b.size].sort((x, y) => y - x)
const BRIEFS = [
  ['A cable clip for a 6 mm cable that screws to a wall with one M3 screw', p => p.length >= 1 && size(p[0].box)[0] < 60],
  ['A flat plate 80 x 40 x 5 mm with four 4.2 mm holes, 6 mm in from each corner', p => { const s = size(p[0].box); return near(s[0], 80) && near(s[1], 40) && near(s[2], 5) }],
  ['An L bracket, 50 mm legs, 30 mm wide, 4 mm thick, two M4 holes in each leg, with a gusset', p => { const s = size(p[0].box); return near(s[0], 50) && near(s[1], 50) && near(s[2], 30) }],
  ['A round knob 32 mm across and 18 mm tall for a 6 mm D shaft', p => { const s = size(p[0].box); return near(s[0], 32) && near(s[1], 32) }],
  ['A phone stand that holds a phone 9 mm thick upright at 65 degrees with a slot for the charging cable', p => p.length >= 1],
  ['A box with a snap lid for a 60 x 40 x 15 mm battery', p => p.length >= 2 && size(p.reduce((a, b) => a.volume > b.volume ? a : b).box)[0] >= 60],
  ['Two meshing gears, 12 and 36 teeth, module 2, 8 mm wide, on a base plate', p => p.length >= 3],
  ['A hand cranked fan with three blades on a stand', (p, m) => p.length >= 3 && m.length >= 1],
  ['A planter 90 mm wide with a hidden water tray and drain holes', p => p.length >= 2],
  ['A small tower crane with a winch you turn by hand', (p, m) => p.length >= 4 && m.length >= 1],
  ['A pen holder with 7 hexagon cells', p => p.length >= 1],
  ['A wall hook that carries a 2 kg backpack', p => p.length >= 1],
]
const core = await boot(), cap = +arg('usd', 3), only = +arg('only', BRIEFS.length), handler = createHandler({ env: { ...process.env, VERCEL_ENV: '', CADDY_DAILY_USD: String(cap), CADDY_VISITOR_USD: String(cap), CADDY_PER_MINUTE: '9999', CADDY_PER_DAY: '9999' } })
globalThis.fetch = (f => (u, i) => u === './api/agent' ? handler(new Request('http://localhost/api/agent', { ...i, headers: { ...i.headers, origin: 'http://localhost' } })) : f(u, i))(globalThis.fetch)
let spent = 0; const rows = []
for (const [text, fits] of BRIEFS.slice(0, only)) {
  let last = null, usd = 0, builds = 0, model = '', t = Date.now(), err = ''
  const agent = createAgent({ memory: createMemory(null), getDesign: () => null, async build(d) {
    builds++; try { const r = core.run(d.code, Object.fromEntries(d.params.map(p => [p.key, p.value]))), m = r.parts.map(p => core.meshPart(p)), clashes = core.clashes(r.parts, m), c = check(m, { bed: [220, 220, 250], clashes }); last = { m, motion: r.motion, clashes, bad: c.items.filter(i => i.level === 'bad') }; return { ok: true, report: { parts: r.parts.map(p => p.name), clashes, warnings: r.warnings, checks: c.items.filter(i => i.level !== 'ok') } } } catch (e) { last = null; return { ok: false, error: e.message } } } })
  let design = null; try { await agent.send({ text, images: [], persona: 'blunt', power: arg('power', 'auto') }, e => { if (e.type === 'design') design = e.design; if (e.type === 'usage') { usd += e.usd; model = e.model } if (e.type === 'error') err = e.message }) } catch (e) { err = e.message }
  spent += usd; const built = !!(design && last), pass = built && !last.clashes.length && !last.bad.length && !!fits(last.m, last.motion)
  rows.push({ text, pass, built, firstTry: built && builds === 1, builds, clashes: last?.clashes.length ?? null, bad: last?.bad.map(b => b.title) ?? null, rightSize: built ? !!fits(last.m, last.motion) : null, usd: +usd.toFixed(4), seconds: Math.round((Date.now() - t) / 1000), model, err }); const r = rows.at(-1)
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  $${r.usd.toFixed(3)}  ${r.seconds}s  ${r.builds} build${r.builds === 1 ? '' : 's'}  ${text}${r.err ? '  (' + r.err + ')' : ''}`); if (spent >= cap) { console.log('Stopped at the spending cap.'); break }
}
const n = rows.length, pc = f => Math.round(rows.filter(f).length / n * 100)
console.log(`\n${pc(r => r.pass)}% passed, ${pc(r => r.firstTry)}% built first try, $${(spent / n).toFixed(3)} and ${Math.round(rows.reduce((a, r) => a + r.seconds, 0) / n)} s per design on average, $${spent.toFixed(2)} in total.`)
fs.writeFileSync('eval-results.json', JSON.stringify({ at: new Date().toISOString(), rows }, null, 2))
