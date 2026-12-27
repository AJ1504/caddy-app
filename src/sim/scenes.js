// Things to try a design with: meshes in the same format as CAD parts, and a few ready-made places.
// A prop is {id, kind, size, at:[x,y,z], yaw, fixed, color, density g/cm3, friction, bounce}. at is the middle of its underside, in mm.
//   kind 'block' size [w,d,h]   'ball' size radius   'ramp' size [long,wide,high], low end towards -X
const flat = (faces, edges) => {
  const v = [], n = [], i = []
  for (const f of faces) {
    const [a, b, c] = f, p = b.map((q, k) => q - a[k]), q = c.map((r, k) => r - a[k]), m = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], l = Math.hypot(...m), s = v.length / 3
    for (const t of f) { v.push(...t); n.push(...m.map(x => x / l)) }
    for (let k = 2; k < f.length; k++) i.push(s, s + k - 1, s + k)
  }
  return { v: Float32Array.from(v), n: Float32Array.from(n), i: Uint32Array.from(i), e: Float32Array.from(edges.flat(2)) }
}
// Origins are at the centre for blocks and balls, and at the middle of the underside for ramps.
export function blockMesh([w, d, h]) {
  const P = [-1, 1].flatMap(z => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [x * w / 2, y * d / 2, z * h / 2])), f = [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
  return flat(f.map(q => q.map(k => P[k])), [0, 1, 2, 3].flatMap(k => [[P[k], P[(k + 1) % 4]], [P[k + 4], P[4 + (k + 1) % 4]], [P[k], P[k + 4]]]))
}
// under: how far the solid one goes on below the table, so nothing trips over its thin edge.
export const rampPoints = ([l, w, h], under = 0) => [-1, 1].flatMap(s => { const y = s * w / 2, x = -l / 2 - (under ? 6 : 0), z = under ? -6 * h / l : 0; return [[x, y, z - under], [x, y, z], [l / 2, y, -under], [l / 2, y, h]] })
export function rampMesh(size) {
  const p = rampPoints(size), [a, b, c, d, e, f] = [p[1], p[5], p[2], p[6], p[3], p[7]]
  return flat([[a, b, d, c], [a, e, f, b], [c, d, f, e], [a, c, e], [b, f, d]], [[a, b], [c, d], [e, f], [a, c], [b, d], [a, e], [b, f], [c, e], [d, f]])
}
export function ballMesh(r) {
  const U = 28, W = 14, v = [], n = [], i = [], e = [], at = (u, w) => { const a = u / U * 2 * Math.PI, b = w / W * Math.PI; return [Math.sin(b) * Math.cos(a), Math.sin(b) * Math.sin(a), Math.cos(b)] }
  for (let w = 0; w <= W; w++) for (let u = 0; u <= U; u++) { const p = at(u, w); n.push(...p); v.push(...p.map(q => q * r)) }
  for (let w = 0; w < W; w++) for (let u = 0; u < U; u++) { const a = w * (U + 1) + u, b = a + U + 1; if (w) i.push(a, b, a + 1); if (w < W - 1) i.push(a + 1, b, b + 1) }
  // Two seams, so you can see it roll.
  for (let k = 0; k < 40; k++) { const c = t => [Math.cos(t) * r, Math.sin(t) * r], [p, q] = c(k * Math.PI / 20), [s, t] = c((k + 1) * Math.PI / 20); e.push(p, q, 0, s, t, 0, p, 0, q, s, 0, t) }
  return { v: Float32Array.from(v), n: Float32Array.from(n), i: Uint32Array.from(i), e: Float32Array.from(e) }
}
export const meshOf = p => p.kind === 'ball' ? ballMesh(p.size) : p.kind === 'ramp' ? rampMesh(p.size) : blockMesh(p.size)

const WOOD = '#d9b382', INK = '#dbe5ff', r5 = v => Math.max(5, Math.round(v / 5) * 5)
// box: the bounds of the design. front: where +X would put new things clear of it.
const crates = (box, x, y) => { const s = Math.min(40, Math.max(14, r5((box.max[2] - box.min[2]) * .45))), g = s + .6; return [[0, 0], [1, 0], [2, 0], [.5, 1], [1.5, 1], [1, 2]].map(([i, k]) => ({ kind: 'block', size: [s, s, s], at: [x + s / 2, y + (i - 1) * g, k * s], color: WOOD, density: .25, friction: .6 })) }
const ramp = (box, x, y) => { const w = Math.max(100, r5((box.max[1] - box.min[1]) * 1.7)), l = Math.max(160, r5((box.max[0] - box.min[0]) * 2)); return [{ kind: 'ramp', size: [l, w, l * .2], at: [x + l / 2, y, 0], fixed: true, color: INK, friction: 1 }] }
export const scenes = [
  { id: 'table', name: 'Table', props: () => [] },
  { id: 'ramp', name: 'Ramp', props: b => ramp(b, b.max[0] + 70, (b.min[1] + b.max[1]) / 2) },
  { id: 'crates', name: 'Crates', props: b => crates(b, b.max[0] + 110, (b.min[1] + b.max[1]) / 2) },
  { id: 'bumps', name: 'Bumpy floor', props: b => Array.from({ length: 7 }, (_, i) => ({ kind: 'block', size: [6, 260, 2 + (i % 3)], at: [b.max[0] + 60 + i * 38, (b.min[1] + b.max[1]) / 2 + (i % 2 ? 30 : -30), 0], fixed: true, color: INK, friction: 1 })) },
]
// What spawn() can add. at: a free spot on the table beside the design. top: the point just above it.
export const spawnables = {
  ball: (b, at, top) => { const r = 9; return [{ kind: 'ball', size: r, at: [top[0] + 3, top[1] + 2, top[2] + 60], color: '#ff7a59', density: .9, friction: .8, bounce: .65 }] },
  block: (b, at) => [{ kind: 'block', size: [22, 22, 22], at: [at[0] + 11, at[1], at[2]], color: '#ffb000', density: .5, friction: .8 }],
  ramp: (b, at) => ramp(b, at[0], at[1]),
  'crate stack': (b, at) => crates(b, at[0], at[1]),
}
