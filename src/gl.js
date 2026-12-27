// Tiny WebGL2 renderer for CAD parts: lit solids, thick crisp edges, blueprint mode, cast shadow, picking.
// Z is up, units are mm. No dependencies.
const VS = `#version 300 es
layout(location=0) in vec3 P;layout(location=1) in vec3 N;uniform mat4 V,M;uniform vec4 shadow;uniform mat4 VM;out vec3 n,q,wp;
void main(){vec4 w=M*vec4(P,1.);if(shadow.w>0.)w.xy+=shadow.xy*(w.z-shadow.z),w.z=shadow.z;wp=w.xyz;n=mat3(VM)*mat3(M)*N;q=(VM*w).xyz;gl_Position=V*w;}`
const FS = `#version 300 es
precision highp float;in vec3 n,q,wp;uniform vec4 clip;uniform vec3 color,paper;uniform float fill,glow;uniform vec4 flat_;out vec4 o;
void main(){if(dot(wp,clip.xyz)>clip.w)discard;if(flat_.a>0.){o=vec4(flat_.rgb*flat_.a,flat_.a);return;}
vec3 N=normalize(n);bool in_=!gl_FrontFacing;if(in_)N=-N;vec3 E=normalize(-q);
float k=max(dot(N,normalize(vec3(-.45,.75,.6))),0.),f=max(dot(N,normalize(vec3(.8,.1,.45))),0.),up=.5+.5*N.y;
float s=pow(max(dot(reflect(-normalize(vec3(-.45,.75,.6)),N),E),0.),38.),rim=pow(1.-max(dot(N,E),0.),3.);
vec3 amb=mix(paper*.55+.1,vec3(.78,.82,.9),up);
vec3 c=color*(amb*.66+k*.5*vec3(1.,.97,.92)+f*.36)+s*.2+rim*.12*mix(paper,vec3(1.),.6);c=mix(c,vec3(1.,.72,.1),glow*.35);
if(in_&&clip.w<1e5)c*=.8;o=vec4(mix(paper,c,fill),1.);}`
const LV = `#version 300 es
layout(location=0) in vec3 A;layout(location=1) in vec3 B;uniform mat4 V,M;uniform vec2 res;uniform float px;out vec3 wp;
void main(){vec4 a=V*M*vec4(A,1.),b=V*M*vec4(B,1.);vec2 c=vec2(gl_VertexID&1,(gl_VertexID>>1)&1);
vec2 d=(b.xy/b.w-a.xy/a.w)*res;d=length(d)<1e-4?vec2(1.,0.):normalize(d);vec4 p=c.x<.5?a:b;wp=(M*vec4(c.x<.5?A:B,1.)).xyz;
p.xy+=(vec2(-d.y,d.x)*(c.y*2.-1.)+d*(c.x*2.-1.)*.5)*px/res*p.w;p.z-=.0007*p.w;gl_Position=p;}`
const LF = `#version 300 es
precision highp float;uniform vec4 ink,clip;in vec3 wp;out vec4 o;void main(){if(dot(wp,clip.xyz)>clip.w)discard;o=vec4(ink.rgb*ink.a,ink.a);}`

export const M4 = {
  id: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o },
  move: (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1],
  scale: (x, y = x, z = x) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1],
  // rotate by `a` radians about unit axis through point p
  spin([x, y, z], a, p = [0, 0, 0]) {
    const c = Math.cos(a), s = Math.sin(a), t = 1 - c
    const r = [t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0, t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0, t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0, 0, 0, 0, 1]
    return M4.mul(M4.mul(M4.move(...p), r), M4.move(-p[0], -p[1], -p[2]))
  },
  apply: (m, [x, y, z]) => [0, 1, 2, 3].map(r => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]),
}
export const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)

export function createScene(canvas, { paper = '#1238c9', ink = '#ffffff', shadow = 0.22, maxDpr = 2 } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, stencil: true, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' })
  if (!gl) return null
  const prog = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h) } gl.linkProgram(p); return new Proxy({ p }, { get: (o, k) => k in o ? o[k] : (o[k] = gl.getUniformLocation(p, k)) }) }
  const A = prog(VS, FS), L = prog(LV, LF)
  const S = {
    gl, parts: [], paper: hex(paper), ink: hex(ink), shadow, line: 1.35, ground: 0, clip: [0, 0, 0, 1e6], // clip: hide points where dot(xyz, clip.xyz) > clip.w
    // yaw/pitch in radians, dist in mm, target in mm; shift moves the subject on screen (-1..1)
    cam: { yaw: -0.7, pitch: 0.42, dist: 330, target: [0, 0, 15], fov: 0.5, shift: [0, 0] },
    // Replaces the geometry. Each part keeps its live state in part.st
    setParts(list) {
      for (const p of S.parts) { gl.deleteVertexArray(p.va); gl.deleteVertexArray(p.la); p.bufs.forEach(b => gl.deleteBuffer(b)) }
      const old = new Map(S.parts.map(p => [p.name, p.st]))
      S.parts = list.map(p => {
        const bufs = [], buf = (t, d) => { const b = gl.createBuffer(); bufs.push(b); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); return b }
        const at = (i, stride, off, div) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, stride, off); gl.vertexAttribDivisor(i, div) }
        const va = gl.createVertexArray(); gl.bindVertexArray(va); buf(gl.ARRAY_BUFFER, p.v); at(0, 0, 0, 0); buf(gl.ARRAY_BUFFER, p.n); at(1, 0, 0, 0); buf(gl.ELEMENT_ARRAY_BUFFER, p.i)
        const la = gl.createVertexArray(); gl.bindVertexArray(la); buf(gl.ARRAY_BUFFER, p.e); at(0, 24, 0, 1); at(1, 24, 12, 1); gl.bindVertexArray(null)
        return { ...p, rgb: hex(p.color || '#dfe4ec'), va, la, bufs, count: p.i.length, type: p.i instanceof Uint16Array ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT, lines: p.e.length / 6,
          // m: matrix, solid: draw faces, fill: 0 blueprint .. 1 full colour, ink: edge opacity, glow: highlight 0..1
          st: old.get(p.name) || { m: M4.id(), solid: true, fill: 1, ink: 0.5, glow: 0 } }
      })
    },
    size() { const d = Math.min(devicePixelRatio || 1, maxDpr), w = Math.max(1, Math.round(canvas.clientWidth * d)), h = Math.max(1, Math.round(canvas.clientHeight * d)); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h } return d },
    matrices() {
      const c = S.cam, cp = Math.cos(c.pitch), sp = Math.sin(c.pitch), cy = Math.cos(c.yaw), sy = Math.sin(c.yaw)
      const f = [cp * cy, cp * sy, sp], r = [-sy, cy, 0], u = [-sp * cy, -sp * sy, cp], e = f.map((v, i) => c.target[i] + v * c.dist), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
      const V = [r[0], u[0], f[0], 0, r[1], u[1], f[1], 0, r[2], u[2], f[2], 0, -dot(r, e), -dot(u, e), -dot(f, e), 1]
      const as = canvas.width / canvas.height, t = 1 / Math.tan(c.fov / 2), n = Math.max(c.dist * 0.05, 1), z = c.dist * 6
      const P = [t / as, 0, 0, 0, 0, t, 0, 0, -c.shift[0], -c.shift[1], (z + n) / (n - z), -1, 0, 0, 2 * z * n / (n - z), 0]
      return [M4.mul(P, V), V]
    },
    draw() {
      const d = S.size(), [VP, V] = S.matrices(); S.VP = VP
      gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clearStencil(0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT)
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.useProgram(A.p); gl.uniformMatrix4fv(A.V, false, VP); gl.uniformMatrix4fv(A.VM, false, V); gl.uniform3fv(A.paper, S.paper); gl.uniform4f(A.clip, 0, 0, 0, 1e6)
      if (S.shadow > 0 && S.cam.pitch > 0.02) { // flat cast shadow, one layer thick thanks to the stencil
        gl.disable(gl.DEPTH_TEST); gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR)
        gl.uniform4f(A.shadow, 0.42, 0.3, S.ground, 1)
        for (const p of S.parts) if (p.st.solid && p.st.fill > 0.02) { gl.uniform4f(A.flat_, 0.01, 0.03, 0.16, S.shadow * p.st.fill); gl.uniformMatrix4fv(A.M, false, p.st.m); gl.bindVertexArray(p.va); gl.drawElements(gl.TRIANGLES, p.count, p.type, 0) }
        gl.disable(gl.STENCIL_TEST)
      }
      gl.enable(gl.DEPTH_TEST); gl.uniform4f(A.shadow, 0, 0, 0, 0); gl.uniform4f(A.flat_, 0, 0, 0, 0); gl.uniform4f(A.clip, ...S.clip)
      for (const p of S.parts) if (p.st.solid) { gl.uniformMatrix4fv(A.M, false, p.st.m); gl.uniform3fv(A.color, p.rgb); gl.uniform1f(A.fill, p.st.fill); gl.uniform1f(A.glow, p.st.glow); gl.bindVertexArray(p.va); gl.drawElements(gl.TRIANGLES, p.count, p.type, 0) }
      gl.useProgram(L.p); gl.uniformMatrix4fv(L.V, false, VP); gl.uniform4f(L.clip, ...S.clip); gl.uniform2f(L.res, canvas.width, canvas.height); gl.uniform1f(L.px, S.line * d * 1); gl.depthMask(false)
      for (const p of S.parts) if (p.st.ink > 0.01 && p.lines) { const k = p.st.fill * (p.st.solid ? 1 : 0), c = S.ink.map((v, i) => v * (1 - k) + p.rgb[i] * 0.28 * k); gl.uniform4f(L.ink, c[0], c[1], c[2], p.st.ink); gl.uniformMatrix4fv(L.M, false, p.st.m); gl.bindVertexArray(p.la); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, p.lines) }
      gl.depthMask(true); gl.bindVertexArray(null)
    },
    // Point in part space (or world, without a part) to CSS pixels inside the canvas.
    project(pt, part) { const w = part ? M4.apply(part.st.m, pt) : pt, q = M4.apply(S.VP || S.matrices()[0], w); return { x: (q[0] / q[3] * 0.5 + 0.5) * canvas.clientWidth, y: (0.5 - q[1] / q[3] * 0.5) * canvas.clientHeight, front: q[3] > 0 } },
    // Which part is under CSS pixel (x, y)? Draws ids, reads one pixel, redraws.
    pick(x, y) {
      const d = S.size(), VP = S.matrices()[0]; gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST)
      gl.useProgram(A.p); gl.uniformMatrix4fv(A.V, false, VP); gl.uniform4f(A.shadow, 0, 0, 0, 0)
      S.parts.forEach((p, i) => { if (!p.st.solid) return; gl.uniform4f(A.flat_, (i + 1) / 255, 0, 0, 1); gl.uniformMatrix4fv(A.M, false, p.st.m); gl.bindVertexArray(p.va); gl.drawElements(gl.TRIANGLES, p.count, p.type, 0) })
      const b = new Uint8Array(4); gl.readPixels(Math.round(x * d), canvas.height - Math.round(y * d), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, b); S.draw(); return S.parts[b[0] - 1] || null
    },
    // Distance that fits the given bounds.
    fit(box, pad = 1.15) { const r = Math.hypot(...box.min.map((v, i) => box.max[i] - v)) / 2, as = canvas.clientWidth / canvas.clientHeight; S.cam.target = box.min.map((v, i) => (v + box.max[i]) / 2); S.cam.dist = r * pad / Math.sin(S.cam.fov / 2) / Math.min(1, as) },
  }
  return S
}
