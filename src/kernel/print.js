// How a part lies on the print bed, and binary STL. Pure JS on kernel meshes.
// flip says how to turn a part for printing:
//   none      as designed
//   'X','Z'   upside down (its top goes on the bed)
//   'Y','-Y','-X','+X'   lay it on that side: the named face goes on the bed
export const POSE = { X: [1, 0, 0, 0, -1, 0, 0, 0, -1], '+X': [0, 0, 1, 0, 1, 0, -1, 0, 0], '-X': [0, 0, -1, 0, 1, 0, 1, 0, 0], Y: [1, 0, 0, 0, 0, 1, 0, -1, 0], '-Y': [1, 0, 0, 0, 0, -1, 0, 1, 0], none: [1, 0, 0, 0, 1, 0, 0, 0, 1] }
POSE.Z = POSE.X; POSE['-Z'] = POSE.none
export const FLIPS = Object.keys(POSE).filter(k => k !== 'none')

const turn = (a, m) => { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i += 3) for (let r = 0; r < 3; r++) o[i + r] = m[r * 3] * a[i] + m[r * 3 + 1] * a[i + 1] + m[r * 3 + 2] * a[i + 2]; return o }

// The part turned for printing, centred on x=y=0 and resting on z=0.
export function layFlat(part, flip = part.flip) {
  const v = turn(part.v, POSE[flip] || POSE.none), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < v.length; i++) { const a = i % 3; if (v[i] < lo[a]) lo[a] = v[i]; if (v[i] > hi[a]) hi[a] = v[i] }
  const off = [-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]], size = hi.map((h, i) => h - lo[i])
  for (let i = 0; i < v.length; i++) v[i] += off[i % 3]
  return { name: part.name, v, i: part.i, size, box: { min: [-size[0] / 2, -size[1] / 2, 0], max: [size[0] / 2, size[1] / 2, size[2]], size } }
}

export function stlBuffer({ v, i: ix }) {
  const keep = []
  for (let t = 0; t < ix.length; t += 3) {
    const [a, b, c] = [ix[t] * 3, ix[t + 1] * 3, ix[t + 2] * 3], u = [v[b] - v[a], v[b + 1] - v[a + 1], v[b + 2] - v[a + 2]], w = [v[c] - v[a], v[c + 1] - v[a + 1], v[c + 2] - v[a + 2]]
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n)
    if (l > 1e-12) keep.push([n[0] / l, n[1] / l, n[2] / l, a, b, c])
  }
  const buf = new ArrayBuffer(84 + keep.length * 50), d = new DataView(buf); 'Caddy, millimetres'.split('').forEach((c, i) => d.setUint8(i, c.charCodeAt(0)))
  d.setUint32(80, keep.length, true); let o = 84
  for (const [x, y, z, a, b, c] of keep) { for (const q of [x, y, z, v[a], v[a + 1], v[a + 2], v[b], v[b + 1], v[b + 2], v[c], v[c + 1], v[c + 2]]) { d.setFloat32(o, q, true); o += 4 } o += 2 }
  return buf
}
export const fileName = name => (name.normalize('NFKD').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'part')
