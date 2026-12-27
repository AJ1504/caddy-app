// Studio renderer (WebGL2, no dependencies): physically based parts under a studio rig, real shadows, blueprint floor,
// hatched section cuts, and liquid glass: panels in the page register a rectangle, and the last pass bends and frosts the
// picture behind them. While nothing moves, each draw() refines the picture (soft light, clean edges) until S.settled.
// Z is up, units are mm.
import { M4, hex } from './gl.js'
import * as G from './render-shaders.js'
import { materialOf, grainAxis, metalTint } from './render-materials.js'
const { KEY, SPREAD } = G, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l) }
const r2 = (i, s = 0) => [(.5 + s + i * .7548776662466927) % 1, (.5 + s * 1.7 + i * .5698402909980532) % 1]
const NOCLIP = [0, 0, 0, 1e6], ANGLES = [45, 135, 22, 112, 68, 158, 5, 95].map(a => a * Math.PI / 180)

export function createRenderer(canvas, { paper = '#1238c9', deep = '#071a66', ink = '#ffffff' } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' }); if (!gl) return null
  let R = null, T = null, uid = 1, scale = 0, last = 0, slow = 0, calm = 0, bad = 0, ema = 16, was = new Float64Array(0), refresh = true, epoch = 0
  const I = M4.id(), phone = !!globalThis.matchMedia?.('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600, TOP = phone ? .8 : 1 // phones: smaller moving picture, one shadow size down, no floor mirror, fewer samples

  // ---------- GPU objects (rebuilt if the context is lost) ----------
  const prog = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS) && !gl.isContextLost()) throw Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h) } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw Error(gl.getProgramInfoLog(p)); return new Proxy({ p }, { get: (o, k) => k in o ? o[k] : (o[k] = gl.getUniformLocation(p, k)) }) }
  const tex = (w, h, i, f, t, min = gl.NEAREST, mag = min) => { const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); gl.texImage2D(gl.TEXTURE_2D, 0, i, w, h, 0, f, t, null); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mag); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return x }
  const fbo = (...at) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); for (const [slot, o, rb] of at) rb ? gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, o) : gl.framebufferTexture2D(gl.FRAMEBUFFER, slot, gl.TEXTURE_2D, o, 0); return f }
  const good = () => gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
  const COLOR = gl.COLOR_ATTACHMENT0, DS = gl.DEPTH_STENCIL_ATTACHMENT
  function boot() {
    gl.getExtension('EXT_color_buffer_float'); gl.getExtension('EXT_color_buffer_half_float')
    const made = new Map(), P = k => { let p = made.get(k); if (!p) { const d = k.split(' ').map(x => x && `#define ${x}\n`).join(''); made.set(k, p = prog(G.PART_V, G.partF(d))) } return p }
    const samp = (cmp, f) => { const s = gl.createSampler(); gl.samplerParameteri(s, gl.TEXTURE_MIN_FILTER, f); gl.samplerParameteri(s, gl.TEXTURE_MAG_FILTER, f); gl.samplerParameteri(s, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.samplerParameteri(s, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.samplerParameteri(s, gl.TEXTURE_COMPARE_MODE, cmp ? gl.COMPARE_REF_TO_TEXTURE : gl.NONE); gl.samplerParameteri(s, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL); return s }
    const map = n => { const t = tex(n, n, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT), f = fbo([gl.DEPTH_ATTACHMENT, t]); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); return { t, f, n } }
    const h = tex(4, 4, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT), hf = fbo([COLOR, h]), half = good(); gl.deleteFramebuffer(hf); gl.deleteTexture(h); while (gl.getError()) { /* clear */ }
    R = { P, D: prog(G.DEPTH_V, G.DEPTH_F), F: prog(G.FLOOR_V, G.FLOOR_F), L: prog(G.LINE_V, G.LINE_F), C: prog(G.CAP_V, G.CAP_F), B: prog(G.QUAD, G.BG_F), A: prog(G.QUAD, G.AO_F), K: prog(G.QUAD, G.COMPOSE_F), S: prog(G.QUAD, G.SHOW_F), W: prog(G.QUAD, G.SAVE_F), Z: prog(G.QUAD, G.GLASS_F),
      none: gl.createVertexArray(), raw: samp(false, gl.NEAREST), lin: samp(false, gl.LINEAR), cmp: samp(true, gl.LINEAR), key: map(2048), keyLow: map(1024), dome: map(1024), half, resolve: true, ms: Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), max: Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)) }
  }
  // ms: multisampled (live view). Saved pictures skip it: their many jittered samples already smooth every edge.
  function targets(W, H, ms, two) {
    const t = { W, H, ms, rb: [], tx: [], fb: [] }, X = (...a) => { const x = tex(...a); t.tx.push(x); return x }, Fb = (...a) => { const f = fbo(...a); t.fb.push(f); return f }, rb = f => { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, R.ms, f, W, H); t.rb.push(r); return r }
    t.cT = X(W, H, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR); t.dT = X(W, H, gl.DEPTH24_STENCIL8, gl.DEPTH_STENCIL, gl.UNSIGNED_INT_24_8); t.re = Fb([COLOR, t.cT], [DS, t.dT]); t.draw = t.re
    if (ms) { t.draw = Fb([COLOR, rb(gl.SRGB8_ALPHA8), 1], [DS, rb(gl.DEPTH24_STENCIL8), 1]); if (!good()) t.draw = t.re }
    t.aw = Math.max(W >> 1, 1); t.ah = Math.max(H >> 1, 1); t.aT = X(t.aw, t.ah, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE); t.ao = Fb([COLOR, t.aT])
    t.mT = X(t.aw, t.ah, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR); { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, t.aw, t.ah); t.rb.push(r); t.mir = Fb([COLOR, t.mT], [gl.DEPTH_ATTACHMENT, r, 1]) }
    t.acc = Array.from({ length: two ? 2 : 1 }, () => { const x = R.half ? X(W, H, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT) : X(W, H, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE); return { x, f: Fb([COLOR, x]) } })
    t.vT = X(W, H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR); t.view = Fb([COLOR, t.vT]); return t
  }
  const free = t => { if (!t) return; t.tx.forEach(x => gl.deleteTexture(x)); t.rb.forEach(x => gl.deleteRenderbuffer(x)); t.fb.forEach(x => gl.deleteFramebuffer(x)) }

  // The average direction of the faces meeting at each drawn edge, so edges can catch the light like a worn corner.
  function edgeNormals(p) {
    const E = p.e, m = new Map(), key = (a, i) => `${Math.round(a[i] * 50)},${Math.round(a[i + 1] * 50)},${Math.round(a[i + 2] * 50)}`, ks = new Array(E.length / 3)
    for (let i = 0; i < E.length; i += 3) { const k = ks[i / 3] = key(E, i); if (!m.has(k)) m.set(k, [0, 0, 0]) }
    for (let i = 0; i < p.v.length; i += 3) { const s = m.get(key(p.v, i)); if (s) { s[0] += p.n[i]; s[1] += p.n[i + 1]; s[2] += p.n[i + 2] } }
    const o = new Float32Array(E.length); ks.forEach((k, i) => { const s = m.get(k), l = Math.hypot(...s); if (l > .3) for (let a = 0; a < 3; a++) o[i * 3 + a] = s[a] / l }); return o
  }
  function gpu(p) {
    const bufs = p.bufs = [], buf = (t, d) => { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); return b }, at = (i, n, s, o, div = 0) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, s, o); gl.vertexAttribDivisor(i, div) }
    p.va = gl.createVertexArray(); gl.bindVertexArray(p.va); buf(gl.ARRAY_BUFFER, p.v); at(0, 3, 0, 0); buf(gl.ARRAY_BUFFER, p.n); at(1, 3, 0, 0); buf(gl.ELEMENT_ARRAY_BUFFER, p.i)
    p.la = gl.createVertexArray(); gl.bindVertexArray(p.la); if (p.lines) { buf(gl.ARRAY_BUFFER, p.e); at(0, 3, 24, 0, 1); at(1, 3, 24, 12, 1); buf(gl.ARRAY_BUFFER, p.en); at(2, 3, 24, 0, 1); at(3, 3, 24, 12, 1) } gl.bindVertexArray(null); p.field = null; if (p.src) paint(p)
  }
  function upload(p) {
    let box = p.box; if (!box?.min) { const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9]; for (let i = 0; i < p.v.length; i++) { const a = i % 3; if (p.v[i] < min[a]) min[a] = p.v[i]; if (p.v[i] > max[a]) max[a] = p.v[i] } box = { min, max } }
    const q = { ...p, box, uid: uid++, rev: 0, reach: 0, src: null, count: p.i.length, type: p.i instanceof Uint16Array ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT, lines: (p.e?.length || 0) / 6 }
    q.mat = materialOf(q); q.axis = grainAxis(q, q.mat); q.rgb = hex(/^#[0-9a-f]{6}$/i.test(p.color || '') ? p.color : '#dfe4ec'); q.tone = q.mat.metal > .5 ? metalTint(q.rgb) : q.rgb; q.en = q.lines ? edgeNormals(q) : null
    if (!S.lost) gpu(q); return q
  }
  function paint(p) {
    p.field?.forEach(b => gl.deleteBuffer(b)); p.field = null; gl.bindVertexArray(p.va); gl.disableVertexAttribArray(2); gl.disableVertexAttribArray(3); const f = p.src
    if (f) { const mk = (i, d, n) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 0, 0); return b }, c = new Float32Array(p.v.length / 3 * 4); for (let i = 0; i < c.length / 4; i++) { c[i * 4] = f.colors[i * 3]; c[i * 4 + 1] = f.colors[i * 3 + 1]; c[i * 4 + 2] = f.colors[i * 3 + 2]; c[i * 4 + 3] = 1 } p.field = [mk(2, f.displacement || new Float32Array(p.v.length), 3), mk(3, c, 4)] }
    gl.bindVertexArray(null)
  }
  const drop = p => { if (S.lost) return; gl.deleteVertexArray(p.va); gl.deleteVertexArray(p.la); p.bufs.forEach(b => gl.deleteBuffer(b)); p.field?.forEach(b => gl.deleteBuffer(b)) }

  const S = {
    parts: [], props: [], glass: [], paper: hex(paper), deep: hex(deep), ink: hex(ink), ground: 0, floor: 1, cell: 10, clip: NOCLIP, bend: 0, ao: true, aoSize: 12, maxDpr: 2, mirror: 1,
    // quality: 'auto' lowers the resolution only while things move and only if the device needs it, and starts phones on a cheaper setting. settled: nothing left to refine.
    quality: 'auto', settled: false, samples: 0, scale: 1, lost: false, onrestore: null,
    cam: { yaw: -0.7, pitch: 0.42, dist: 330, target: [0, 0, 15], fov: 0.5, shift: [0, 0] },
    setParts(list) { epoch++; const old = new Map(S.parts.map(p => [p.name, p.st])); S.parts.forEach(drop); S.parts = list.map(p => ({ ...upload(p), st: old.get(p.name) || { m: I, solid: true, fill: 1, ink: 0.3, glow: 0 } })) },
    // Physics scenery: [{id, mesh, color, matrix, material?}]
    setProps(list) { const old = new Map(S.props.map(p => [p.id, p])); S.props = list.map(q => { const p = old.get(q.id) || { ...upload({ ...q.mesh, color: q.color, material: q.material, name: q.name, id: q.id }), st: { solid: true, fill: 1, ink: 0.25, glow: 0 } }; old.delete(q.id); p.st.m = q.matrix; return p }); if (old.size) epoch++; old.forEach(drop) },
    // Per-vertex displacement (mm) and colour (rgb 0..1) for stress results. null clears it.
    setField(name, f) { const p = S.parts.find(p => p.name === name); if (!p) return; p.src = f || null; p.rev++; p.reach = 0; if (f?.displacement) for (const v of f.displacement) p.reach = Math.max(p.reach, Math.abs(v)); if (!S.lost) paint(p) },
    size() { const d = Math.min(devicePixelRatio || 1, S.quality === 'low' ? Math.min(S.maxDpr, 1.5) : S.maxDpr), w = Math.max(2, Math.round(canvas.clientWidth * d)), h = Math.max(2, Math.round(canvas.clientHeight * d)); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; refresh = true } if (!S.lost && (T?.W !== w || T?.H !== h)) { free(T); T = targets(w, h, true); refresh = true } return d },
    basis(c = S.cam) { const cp = Math.cos(c.pitch), sp = Math.sin(c.pitch), cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), f = [cp * cy, cp * sy, sp]; return { f, r: [-sy, cy, 0], u: [-sp * cy, -sp * sy, cp], eye: f.map((v, i) => c.target[i] + v * c.dist) } },
    // nudge: sub-pixel shift; lens: how far the eye moves across the lens, keeping the target sharp
    matrices(c = S.cam, as = canvas.clientWidth / Math.max(canvas.clientHeight, 1), nudge = [0, 0], lens = [0, 0]) {
      const { f, r, u, eye } = S.basis(c), e = eye.map((v, i) => v + r[i] * lens[0] + u[i] * lens[1]), view = [r[0], u[0], f[0], 0, r[1], u[1], f[1], 0, r[2], u[2], f[2], 0, -dot(r, e), -dot(u, e), -dot(f, e), 1]
      const t = 1 / Math.tan(c.fov / 2), n = Math.max(c.dist * 0.08, 1), z = c.dist * 7, sx = c.shift[0] + nudge[0] + lens[0] * t / as / c.dist, sy = c.shift[1] + nudge[1] + lens[1] * t / c.dist
      return [M4.mul([t / as, 0, 0, 0, 0, t, 0, 0, -sx, -sy, (z + n) / (n - z), -1, 0, 0, 2 * z * n / (n - z), 0], view), view, n, z, t]
    },

    draw() {
      if (S.lost) { S.settled = true; return } const d = S.size(), now = performance.now(), Q = scene(d); S.VP = S.matrices()[0]
      const moved = changed(Q) || refresh, N = S.quality === 'low' ? 20 : S.quality === 'high' ? 64 : phone ? 32 : 48, goal = R.half ? N : 12; refresh = false
      if (moved) {
        pace(now - last, S.samples === 1); Q.sc = S.scale = scale; Q.lite = S.quality === 'low' || (S.quality === 'auto' && (phone || scale < .62))
        render(Q, T, 0); compose(T, T.view, 1, true); S.samples = 1; S.settled = false; T.sc = Q.sc
      } else if (S.samples < goal) {
        const n = S.samples; Q.lite = S.quality === 'low' || (S.quality === 'auto' && phone); if (n === 1) compose(T, T.acc[0].f, 1, false)
        render(Q, T, n); compose(T, T.acc[0].f, 1.5 / (n + 3.5), false); show(T); S.samples = n + 1; S.settled = S.samples >= goal; S.scale = 1
      } else S.settled = true
      last = now; glass(d)
    },
    // A picture of the current view without any panels: a PNG up to 4K. fit frames the whole model (default) and fit:false keeps
    // the view as it is. dof 0..1 softens what is far from the middle. transparent leaves out the blueprint, keeps the shadow.
    async still(width = 1920, height = 1440, { transparent = false, fit = true, dof = 0, samples = 96, onProgress } = {}) {
      if (S.lost) throw Error('The 3D view is not ready.'); const k = Math.min(1, 4096 / Math.max(width, height), R.max / Math.max(width, height)), w = Math.max(16, Math.round(width * k)), h = Math.max(16, Math.round(height * k)), run = epoch, tooLate = () => S.lost || run !== epoch
      const Q = scene(Math.max(1, Math.min(w, h) / 850), w, h); Q.all = Q.all.map(o => ({ ...o, st: { ...o.st, m: [...o.st.m] }, rev: 0 })); Q.cam = { ...S.cam, target: [...S.cam.target], shift: [0, 0] }; Q.clip = [...Q.clip]; if (fit) frameAll(Q); else if (w / h < canvas.clientWidth / canvas.clientHeight) Q.cam.dist *= canvas.clientWidth / canvas.clientHeight / (w / h)
      while (gl.getError()) { /* clear */ } const t = targets(w, h, false, transparent), N = R.half ? samples : 12
      try {
        if (gl.getError()) throw Error('This device ran out of graphics memory. Try a smaller picture.')
        for (let n = 1; n <= N; n++) {
          for (let e = 0; e < t.acc.length; e++) { Q.flat = transparent ? [e, e, e, 1] : null; Q.lens = dof ? lens(n, dof * Q.cam.dist * .007) : null; render(Q, t, n); compose(t, t.acc[e].f, 1 / n, false) }
          if (n % 4 === 0) { gl.flush(); onProgress?.(n / N); await new Promise(r => setTimeout(r)); if (tooLate()) throw Error('The model changed while the picture was being made. Try again.') }
        }
        quad(R.W, t.view, w, h); bind(0, t.acc[0].x, R.W.im); bind(1, (t.acc[1] || t.acc[0]).x, R.W.im2); gl.uniform1f(R.W.matte, transparent ? 1 : 0); gl.uniform1f(R.W.high, h); gl.drawArrays(gl.TRIANGLES, 0, 3)
        const px = new Uint8ClampedArray(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0)
        return await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(Error('The picture could not be saved.')), 'image/png'))
      } finally { if (!S.lost) free(t) }
    },
    project(pt, part) { const w = part ? M4.apply(part.st.m, pt) : pt, q = M4.apply(S.VP || S.matrices()[0], w); return { x: (q[0] / q[3] * .5 + .5) * canvas.clientWidth, y: (.5 - q[1] / q[3] * .5) * canvas.clientHeight, front: q[3] > 0 } },
    ray(x, y) { const { r, u, f, eye } = S.basis(), t = Math.tan(S.cam.fov / 2), as = canvas.clientWidth / canvas.clientHeight, a = (x / canvas.clientWidth * 2 - 1 - S.cam.shift[0]) * t * as, b = (1 - y / canvas.clientHeight * 2 - S.cam.shift[1]) * t, d = f.map((v, i) => -v + r[i] * a + u[i] * b), l = Math.hypot(...d); return { origin: eye, dir: d.map(v => v / l) } },
    // Nearest visible surface under a CSS pixel: {part, point, normal} in world space plus local ones.
    hit(x, y, list = S.parts) {
      const { origin: o, dir: d } = S.ray(x, y); let best = null
      for (const p of list) { if (!p.st.solid || p.st.fill < .5) continue
        const m = p.st.m, R = v => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[4] * v[0] + m[5] * v[1] + m[6] * v[2], m[8] * v[0] + m[9] * v[1] + m[10] * v[2]], O = R([o[0] - m[12], o[1] - m[13], o[2] - m[14]]), D = R(d), { v, i: ix } = p
        if (p.box) { let a = 0, b = Infinity; for (let k = 0; k < 3; k++) { const s = (p.box.min[k] - .1 - O[k]) / D[k], e = (p.box.max[k] + .1 - O[k]) / D[k]; a = Math.max(a, Math.min(s, e)); b = Math.min(b, Math.max(s, e)) } if (a > b || (best && a > best.t)) continue }
        for (let k = 0; k < ix.length; k += 3) { const a = ix[k] * 3, b = ix[k + 1] * 3, c = ix[k + 2] * 3, e1x = v[b] - v[a], e1y = v[b + 1] - v[a + 1], e1z = v[b + 2] - v[a + 2], e2x = v[c] - v[a], e2y = v[c + 1] - v[a + 1], e2z = v[c + 2] - v[a + 2], hx = D[1] * e2z - D[2] * e2y, hy = D[2] * e2x - D[0] * e2z, hz = D[0] * e2y - D[1] * e2x, q = e1x * hx + e1y * hy + e1z * hz; if (Math.abs(q) < 1e-9) continue
          const sx = O[0] - v[a], sy = O[1] - v[a + 1], sz = O[2] - v[a + 2], U = (sx * hx + sy * hy + sz * hz) / q; if (U < 0 || U > 1) continue; const wx = sy * e1z - sz * e1y, wy = sz * e1x - sx * e1z, wz = sx * e1y - sy * e1x, w = (D[0] * wx + D[1] * wy + D[2] * wz) / q; if (w < 0 || U + w > 1) continue; const t = (e2x * wx + e2y * wy + e2z * wz) / q; if (t < 1e-3 || (best && t >= best.t)) continue
          const L = [O[0] + D[0] * t, O[1] + D[1] * t, O[2] + D[2] * t]; if (S.clip[3] < 1e5) { const g = M4.apply(m, L); if (g[0] * S.clip[0] + g[1] * S.clip[1] + g[2] * S.clip[2] > S.clip[3]) continue }
          const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x, l = Math.hypot(nx, ny, nz) || 1; best = { t, part: p, local: L, localNormal: [nx / l, ny / l, nz / l] } } }
      if (best) { const m = best.part.st.m, n = best.localNormal; best.point = M4.apply(m, best.local).slice(0, 3); best.normal = [0, 1, 2].map(r => m[r] * n[0] + m[4 + r] * n[1] + m[8 + r] * n[2]) }
      return best
    },
  }

  // ---------- one frame ----------
  const scene = (d, w = T.W, h = T.H) => ({ all: [...S.parts.map((p, i) => ({ p, st: p.st, i, clip: S.clip })), ...S.props.map((p, i) => ({ p, st: p.st, i, clip: NOCLIP }))], cam: S.cam, clip: S.clip, cut: S.clip[3] < 1e5, w, h, d, sc: 1, flat: null, lens: null, lite: false })
  // Everything that shapes the picture, compared with the last frame. Glass is left out on purpose: it is drawn on top.
  function changed(Q) {
    const c = Q.cam, a = [Q.w, Q.h, c.yaw, c.pitch, c.dist, c.fov, ...c.target, ...c.shift, ...S.clip, S.bend, S.ground, S.floor, S.cell, S.mirror, +S.ao, S.aoSize, ...S.paper, ...S.deep, ...S.ink, ['auto', 'low', 'high'].indexOf(S.quality)]
    for (const { p, st } of Q.all) a.push(p.uid, p.rev, +st.solid, st.fill, st.ink, st.glow, ...st.m)
    let same = a.length === was.length; for (let i = 0; same && i < a.length; i++) if (a[i] !== was[i]) same = false; if (!same) was = Float64Array.from(a); return !same
  }
  // Resolution while moving: drops when frames run late, climbs back carefully.
  function pace(dt, again) {
    if (S.quality !== 'auto') { scale = S.quality === 'low' ? .7 : 1; return } scale = Math.min(scale || TOP, TOP); if (!again || dt < 3 || dt > 160) return
    ema += (Math.min(dt, 60) - ema) * .12; slow = ema > 23 ? slow + 1 : 0; calm = ema < 18 ? calm + 1 : 0
    if (slow > 7 && scale > .5) { if (calm === 0 && bad) bad = Math.min(bad * 2, 16); scale = Math.max(.5, scale * .84); slow = 0; ema = 17 } else if (calm > 90 * (bad || 1) && scale < TOP) { scale = Math.min(TOP, scale / .9); calm = 0; bad = bad || 1 }
  }
  const lens = (n, r) => { const [a, b] = r2(n * 5, .13), q = Math.sqrt(a) * r; return [Math.cos(b * 6.2832) * q, Math.sin(b * 6.2832) * q] }
  const quad = (P, f, w, h) => { gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, w, h); gl.useProgram(P.p); gl.bindVertexArray(R.none) }
  const bind = (u, t, loc, s = null) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t); gl.bindSampler(u, s); if (loc) gl.uniform1i(loc, u) }
  const corners = (o, f) => { const { min, max } = o.p.box, g = o.p.reach * Math.abs(S.bend); for (let k = 0; k < 8; k++) f(M4.apply(o.st.m, [k & 1 ? max[0] + g : min[0] - g, k & 2 ? max[1] + g : min[1] - g, k & 4 ? max[2] + g : min[2] - g])) }
  const common = (P, Q, vw, vh) => { gl.uniform3fv(P.paper, Q.flat ? [.62, .64, .68] : S.paper); gl.uniform3fv(P.deep, S.deep); gl.uniform2f(P.vp, vw, vh); gl.uniform4f(P.flatBg, ...(Q.flat || [0, 0, 0, 0])) }

  // Light-space box round everything that throws a shadow, snapped so shadows hold still while the model moves.
  function lightBox(Q, L, n) {
    const Z = L.map(v => -v), X = unit(cross(Math.abs(L[2]) > .99 ? [0, 1, 0] : [0, 0, 1], L)), Y = cross(L, X), c = Q.cam, m = c.dist * Math.tan(c.fov / 2) * 4, tc = [dot(c.target, X), dot(c.target, Y)], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]
    for (const o of Q.all) if (o.st.solid && o.st.fill > .02) corners(o, w => { [dot(w, X), dot(w, Y), dot(w, Z)].forEach((v, i) => { if (v < lo[i]) lo[i] = v; if (v > hi[i]) hi[i] = v }) }); if (lo[0] > hi[0]) return null
    const S2 = [], C = []; for (let i = 0; i < 2; i++) { const a = Math.max(lo[i], tc[i] - m), b = Math.min(hi[i], tc[i] + m), s = 2 ** (Math.ceil(Math.log2(Math.max((b - a) * 1.03 + 1, 4)) * 6) / 6), px = s / n; S2[i] = s; C[i] = Math.round((a + b) / 2 / px) * px }
    const z0 = lo[2] - 1, sz = hi[2] - z0 + 1, row = (v, s, o) => [v[0] / s, v[1] / s, v[2] / s, o], a = row(X, S2[0], .5 - C[0] / S2[0]), b = row(Y, S2[1], .5 - C[1] / S2[1]), z = row(Z, sz, -z0 / sz), cols = (...r) => [0, 1, 2, 3].flatMap(i => r.map(q => q[i]))
    return { L, M: cols(a, b, z, [0, 0, 0, 1]), S: [S2[0], S2[1], sz, Math.max(...S2) / n] }
  }
  function shadow(Q, map, L) {
    const B = lightBox(Q, L, map.n); gl.bindFramebuffer(gl.FRAMEBUFFER, map.f); gl.viewport(0, 0, map.n, map.n); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.clear(gl.DEPTH_BUFFER_BIT); if (!B) return null
    const P = R.D; gl.useProgram(P.p); gl.uniformMatrix4fv(P.VP, false, M4.mul([2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, -1, -1, -1, 1], B.M)); gl.uniform1f(P.bend, S.bend); gl.vertexAttrib3f(2, 0, 0, 0); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.2, 2)
    for (const o of Q.all) if (o.st.solid && o.st.fill > .02) { gl.uniform4f(P.clip, ...o.clip); gl.uniform1f(P.fill, o.st.fill); gl.uniformMatrix4fv(P.M, false, o.st.m); gl.bindVertexArray(o.p.va); gl.drawElements(gl.TRIANGLES, o.p.count, o.p.type, 0) }
    gl.disable(gl.POLYGON_OFFSET_FILL); return B
  }
  const lights = (P, Q, key, dome, acc) => { bind(4, Q.keyMap.t, P.kRaw, R.raw); bind(5, Q.keyMap.t, P.kCmp, R.cmp); bind(6, R.dome.t, P.dCmp, R.cmp); gl.uniform1f(P.shOn, key ? 1 : 0); gl.uniform1f(P.acc, acc); gl.uniform1f(P.turn, Q.turn); gl.uniform1i(P.taps, Q.lite ? 7 : 12); const k = key || { M: I, S: [1, 1, 1, 0], L: KEY }, m = dome || { M: I, S: [1, 1, 1, 0], L: [0, 0, 1] }; gl.uniformMatrix4fv(P.kM, false, k.M); gl.uniform4f(P.kS, ...k.S); gl.uniform3fv(P.kL, k.L); gl.uniformMatrix4fv(P.dM, false, m.M); gl.uniform4f(P.dS, ...m.S); gl.uniform3fv(P.dL, m.L) }
  function solids(Q, def, VP, eye, vw, vh, mirror, setup) {
    for (const cut of Q.cut ? [' CUT', ''] : ['']) { let P = null
      for (const o of Q.all) { const { p, st } = o; if (!st.solid || (Q.cut && (o.clip === NOCLIP) === !!cut)) continue
        if (!P) { P = R.P(def + cut); gl.useProgram(P.p); common(P, Q, vw, vh); gl.uniformMatrix4fv(P.VP, false, VP); gl.uniform3fv(P.eye, eye); const b = unit([-Math.cos(Q.cam.yaw), -Math.sin(Q.cam.yaw), .38]); gl.uniform3fv(P.back, b); gl.uniform1f(P.bend, S.bend); gl.uniform2f(P.mirror, mirror, S.ground); gl.uniform1f(P.grade, Q.cam.dist * .07); gl.uniform1f(P.sil, Q.d * Q.sc); gl.uniform4f(P.room, ...Q.cam.target, 1 / Q.cam.dist); setup?.(P); gl.vertexAttrib3f(2, 0, 0, 0); gl.vertexAttrib4f(3, 0, 0, 0, 0) }
        const m = p.mat; gl.uniform4f(P.clip, ...o.clip); gl.uniformMatrix4fv(P.M, false, st.m); gl.uniform3fv(P.color, p.tone); gl.uniform1f(P.fill, st.fill); gl.uniform1f(P.glow, st.glow); gl.uniform4f(P.mat, m.rough, m.metal, m.coat, m.grain); gl.uniform4f(P.lay, ...p.axis, m.layer || .2); gl.bindVertexArray(p.va); gl.drawElements(gl.TRIANGLES, p.count, p.type, 0) } }
  }
  // Fill each part's cut with a flat hatched face: count surfaces behind the plane, and where the count is open, the plane is inside the part.
  function caps(Q, VP, vw, vh) {
    const c = Q.clip, N = c.slice(0, 3), X = unit(cross(Math.abs(N[2]) > .9 ? [0, 1, 0] : [0, 0, 1], N)), Y = cross(N, X), D = R.D, C = R.C; gl.enable(gl.STENCIL_TEST); gl.clearStencil(0); gl.clear(gl.STENCIL_BUFFER_BIT); gl.vertexAttrib3f(2, 0, 0, 0)
    const mid = Q.cam.target, off = c[3] - dot(mid, N), o0 = mid.map((v, i) => v + N[i] * off), q = M4.apply(VP, o0), pin = q[3] > 1 ? [(q[0] / q[3] * .5 + .5) * vw, (q[1] / q[3] * .5 + .5) * vh] : [0, 0]
    for (const o of Q.all) { const { p, st } = o; if (o.clip === NOCLIP || !st.solid) continue; let a = 1e9, b = -1e9; const w0 = [0, 0, 0], lo = [1e9, 1e9], hi = [-1e9, -1e9]; corners(o, w => { const h = dot(w, N); a = Math.min(a, h); b = Math.max(b, h); const x = [dot(w, X), dot(w, Y)]; for (let i = 0; i < 2; i++) { lo[i] = Math.min(lo[i], x[i]); hi[i] = Math.max(hi[i], x[i]) } }); if (a >= c[3] || b <= c[3]) continue
      gl.useProgram(D.p); gl.colorMask(false, false, false, false); gl.depthMask(false); gl.disable(gl.DEPTH_TEST); gl.stencilFunc(gl.ALWAYS, 0, 255); gl.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.KEEP, gl.DECR_WRAP); gl.stencilOpSeparate(gl.BACK, gl.KEEP, gl.KEEP, gl.INCR_WRAP)
      gl.uniformMatrix4fv(D.VP, false, VP); gl.uniformMatrix4fv(D.M, false, st.m); gl.uniform1f(D.bend, S.bend); gl.uniform1f(D.fill, 2); gl.uniform4f(D.clip, ...c); gl.bindVertexArray(p.va); gl.drawElements(gl.TRIANGLES, p.count, p.type, 0)
      const bought = p.kind === 'bought', lum = dot(p.rgb, [.3, .6, .1]), face = (bought ? [.80, .87, 1] : [1, .69, 0]).map((v, i) => v * .86 + p.rgb[i] * .14), ctr = [0, 1, 2].map(i => X[i] * (lo[0] + hi[0]) / 2 + Y[i] * (lo[1] + hi[1]) / 2 + N[i] * c[3])
      gl.useProgram(C.p); common(C, Q, vw, vh); gl.colorMask(true, true, true, true); gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.stencilFunc(gl.NOTEQUAL, 0, 255); gl.stencilOp(gl.ZERO, gl.ZERO, gl.ZERO)
      gl.uniformMatrix4fv(C.VP, false, VP); gl.uniform3fv(C.o0, ctr); gl.uniform3fv(C.ex, X.map(v => v * ((hi[0] - lo[0]) / 2 + 1))); gl.uniform3fv(C.ey, Y.map(v => v * ((hi[1] - lo[1]) / 2 + 1))); gl.uniform4f(C.hatch, ...pin, ANGLES[o.i % ANGLES.length], bought ? 5 : 7.5); gl.uniform1f(C.dp, Q.d * Q.sc); gl.uniform3fv(C.face, face); gl.uniform3fv(C.ink, bought ? [.10, .25, .80] : [.36, .17, .0]); gl.uniform1f(C.fill, st.fill); gl.uniform1f(C.glow, st.glow)
      gl.bindVertexArray(R.none); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4) }
    gl.disable(gl.STENCIL_TEST); gl.colorMask(true, true, true, true); gl.depthMask(true)
  }
  function lines(Q, VP, eye, vw, vh) {
    const P = R.L; gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.enable(gl.DEPTH_TEST); gl.depthMask(false); gl.useProgram(P.p); common(P, Q, vw, vh); gl.uniformMatrix4fv(P.VP, false, VP); gl.uniform1f(P.px, 1.1 * Q.d * Q.sc); gl.uniform3fv(P.eye, eye); gl.uniform3fv(P.back, unit([-Math.cos(Q.cam.yaw), -Math.sin(Q.cam.yaw), .38]))
    for (const hidden of [0, 1]) { gl.depthFunc(hidden ? gl.GREATER : gl.LEQUAL)
      for (const o of Q.all) { const { p, st } = o, k = st.fill * (st.solid ? 1 : 0); if (st.ink <= .01 || !p.lines || (p.field && S.bend) || (hidden && k > .5)) continue
        const dark = 1 - (1 - st.ink) ** 1.9, light = st.ink ** 1.55 * (hidden ? .11 * (1 - 2 * k) : 1), c = S.ink.map((v, i) => v * (1 - k) + (p.rgb[i] * .22) ** 2.2 * k)
        const g = hidden ? 0 : st.glow * k, amber = Math.hypot(p.rgb[0] - 1, p.rgb[1] - .69, p.rgb[2]) < .45, hot = amber ? [1, 1, 1] : [1, .43, 0] // a chosen part is outlined, in white if it is amber itself
        gl.uniform1f(P.px, (1.1 + g * 1.1) * Q.d * Q.sc); gl.uniform4f(P.ink, ...c.map((v, i) => v + (hot[i] - v) * g), (light * (1 - k) + dark * k) * (1 - g) + g * .95); gl.uniform1f(P.catchl, p.src ? 0 : k * (1 - g) * Math.min(1, st.ink * 3.4)); gl.uniform3fv(P.color, p.tone); gl.uniform4f(P.clip, ...o.clip); gl.uniformMatrix4fv(P.M, false, st.m); gl.bindVertexArray(p.la); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, p.lines) } }
    gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.BLEND)
  }

  // n = 0: the live frame, everything approximated in one go. n > 0: one exact sample of light, sky, pixel and lens to average.
  function render(Q, t, n) {
    const vw = Math.max(2, Math.round(t.W * Q.sc)), vh = Math.max(2, Math.round(t.H * Q.sc)), as = Q.w / Q.h, acc = n ? 1 : 0; t.vw = vw; t.vh = vh; Q.turn = n * .618034 % 1
    const j = n ? r2(n).map((v, i) => (v - .5) * 2 / (i ? vh : vw)) : [0, 0], ln = Q.lens || [0, 0], [VP, , near, far, tn] = S.matrices(Q.cam, as, j, ln), { r, u, eye } = S.basis(Q.cam), above = eye[2] > S.ground, floor = S.floor > 0 && Q.all.length > 0
    // lights
    let L = KEY; if (n) { const [a, b] = r2(n * 7, .31), q = Math.sqrt(a) * SPREAD, X = unit(cross([0, 0, 1], KEY)), Y = cross(KEY, X); L = unit(KEY.map((v, i) => v + X[i] * Math.cos(b * 6.2832) * q + Y[i] * Math.sin(b * 6.2832) * q)) }
    Q.keyMap = Q.lite ? R.keyLow : R.key; const key = shadow(Q, Q.keyMap, L); let dome = null
    if (n) { const [a, b] = r2(n * 11, .77), z = .07 + .93 * a, s = Math.sqrt(1 - z * z); dome = shadow(Q, R.dome, [s * Math.cos(b * 6.2832), s * Math.sin(b * 6.2832), z]) }
    // the model mirrored in the floor
    const mirr = floor && above && S.mirror > 0 && !Q.lite && !Q.flat ? S.mirror : 0
    if (mirr) { const mw = Math.max(1, Math.round(t.aw * Q.sc)), mh = Math.max(1, Math.round(t.ah * Q.sc)); gl.bindFramebuffer(gl.FRAMEBUFFER, t.mir); gl.viewport(0, 0, t.aw, t.ah); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.frontFace(gl.CW); solids(Q, 'LITE', VP, eye, t.aw, t.ah, 1); gl.frontFace(gl.CCW); bind(0, t.mT); gl.generateMipmap(gl.TEXTURE_2D) }
    // paper, floor
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.draw); gl.viewport(0, 0, vw, vh); gl.disable(gl.BLEND); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(R.none); gl.useProgram(R.B.p); common(R.B, Q, vw, vh); gl.drawArrays(gl.TRIANGLES, 0, 3)
    if (floor) { const P = R.F, c = Q.cam.target; gl.useProgram(P.p); common(P, Q, vw, vh); lights(P, Q, above ? key : null, dome, acc); bind(3, t.mT, P.rf); gl.uniformMatrix4fv(P.VP, false, VP); gl.uniform4f(P.g, c[0], c[1], S.ground, Q.cam.dist * 2.6); gl.uniform3fv(P.eye, eye); gl.uniform1f(P.cell, S.cell); gl.uniform1f(P.mirr, mirr); gl.uniform1f(P.under, S.floor * (above ? 1 : .35)); if (above) { gl.enable(gl.DEPTH_TEST); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 4) } gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.POLYGON_OFFSET_FILL) }
    gl.enable(gl.DEPTH_TEST); solids(Q, '', VP, eye, vw, vh, 0, P => lights(P, Q, key, dome, acc)); if (Q.cut) caps(Q, VP, vw, vh); lines(Q, VP, eye, vw, vh)
    if (t.draw !== t.re) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, t.draw); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, t.re); gl.blitFramebuffer(0, 0, vw, vh, 0, 0, vw, vh, gl.COLOR_BUFFER_BIT, gl.NEAREST); if (R.resolve) { gl.blitFramebuffer(0, 0, vw, vh, 0, 0, vw, vh, gl.DEPTH_BUFFER_BIT, gl.NEAREST); if (R.resolve === true) R.resolve = gl.getError() ? 0 : 1 }
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [COLOR, DS]); if (!R.resolve) prepass(Q, t, VP, vw, vh) }
    // occlusion
    t.use = S.ao ? (n ? .55 : 1) : 0; t.zf = Q.cam.dist * 4; t.pj = [(far + near) / (near - far), 2 * far * near / (near - far)]; t.soft = S.aoSize * .35
    if (S.ao) { const P = R.A; quad(P, t.ao, Math.max(1, vw >> 1), Math.max(1, vh >> 1)); t.av = [Math.max(1, vw >> 1), Math.max(1, vh >> 1)]; bind(0, t.dT, P.z); gl.uniform4f(P.pj, ...t.pj, tn * .5, S.aoSize); gl.uniform4f(P.fr, as / tn, 1 / tn, Q.cam.shift[0], Q.cam.shift[1]); gl.uniform2f(P.vp, vw, vh); gl.uniform1f(P.turn, n * .618 % 1); gl.uniform1f(P.zf, t.zf); gl.drawArrays(gl.TRIANGLES, 0, 3) }
  }
  // Where a multisampled depth buffer cannot be copied, draw depth once more without multisampling.
  function prepass(Q, t, VP, vw, vh) { const P = R.D; gl.bindFramebuffer(gl.FRAMEBUFFER, t.re); gl.viewport(0, 0, vw, vh); gl.colorMask(false, false, false, false); gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(P.p); gl.uniformMatrix4fv(P.VP, false, VP); gl.uniform1f(P.bend, S.bend); gl.vertexAttrib3f(2, 0, 0, 0); for (const o of Q.all) if (o.st.solid) { gl.uniform4f(P.clip, ...o.clip); gl.uniform1f(P.fill, 2); gl.uniformMatrix4fv(P.M, false, o.st.m); gl.bindVertexArray(o.p.va); gl.drawElements(gl.TRIANGLES, o.p.count, o.p.type, 0) } gl.colorMask(true, true, true, true) }
  function compose(t, f, k, screen) {
    const P = R.K; quad(P, f, t.W, t.H); bind(0, t.cT, P.im); bind(1, t.aT, P.ao); bind(2, t.dT, P.z); gl.uniform2f(P.sc, t.vw / t.W, t.vh / t.H); gl.uniform2f(P.vp, t.vw, t.vh); gl.uniform2f(P.aov, ...(t.av || [1, 1])); gl.uniform2f(P.pj, ...t.pj); gl.uniform3f(P.tint, .03, .05, .16); gl.uniform1f(P.use, t.use); gl.uniform1f(P.zf, t.zf); gl.uniform1f(P.soft, t.soft); gl.uniform1f(P.show, screen ? 1 : 0)
    if (k < 1) { gl.enable(gl.BLEND); gl.blendColor(k, k, k, k); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA) } gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.BLEND); t.mips = false
  }
  function show(t) { quad(R.S, t.view, t.W, t.H); bind(0, t.acc[0].x, R.S.im); gl.drawArrays(gl.TRIANGLES, 0, 3); t.mips = false }
  function glass(d) {
    const g = S.glass.slice(0, 10), P = R.Z; quad(P, null, T.W, T.H); bind(0, T.vT, P.im, g.length ? null : R.lin); if (g.length && !T.mips) { gl.generateMipmap(gl.TEXTURE_2D); T.mips = true } gl.uniform2f(P.res, T.W, T.H); gl.uniform1f(P.d, d); gl.uniform1i(P.n, g.length)
    if (g.length) { const a = new Float32Array(40), b = new Float32Array(40); g.forEach((g, i) => { a.set([g.x * d, T.H - (g.y + g.h) * d, g.w * d, g.h * d], i * 4); b.set([Math.min(g.r, g.w / 2, g.h / 2) * d, g.tint, g.frost + Math.log2(d), g.a ?? 1], i * 4) }); gl.uniform4fv(P.rect, a); gl.uniform4fv(P.look, b) }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  function frameAll(Q) {
    const c = Q.cam, P = [], as = Q.w / Q.h; for (const o of Q.all) if (o.clip !== NOCLIP || S.clip === NOCLIP) if (o.st.solid || o.st.ink > .05) corners(o, w => P.push(w)); if (!P.length) return
    c.target = [0, 1, 2].map(i => (Math.min(...P.map(q => q[i])) + Math.max(...P.map(q => q[i]))) / 2); let a = 5, b = 50000
    const span = d => { c.dist = d; const VP = S.matrices(c, as)[0], q = P.map(w => M4.apply(VP, w)); if (q.some(v => v[3] < d * .1)) return [-9, 9, -9, 9]; const x = q.map(v => v[0] / v[3]), y = q.map(v => v[1] / v[3]); return [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)] }
    for (let i = 0; i < 26; i++) { const d = Math.sqrt(a * b), q = span(d); Math.max(q[1] - q[0], q[3] - q[2]) / 2 > .72 ? a = d : b = d } const q = span(b); c.shift = [-(q[0] + q[1]) / 2, -(q[2] + q[3]) / 2]
  }

  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); S.lost = true; S.settled = true; T = null })
  canvas.addEventListener('webglcontextrestored', () => { S.lost = false; epoch++; boot(); for (const p of [...S.parts, ...S.props]) gpu(p); refresh = true; S.settled = false; S.onrestore?.() })
  boot(); return S
}
