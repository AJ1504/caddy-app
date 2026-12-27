// The one definition of how motion entries move parts. t is seconds since the motion started; t = 0 is the design pose
// unless phase or path say otherwise. All angles turn right-handed about `axis` through the point `at`.
//   spin   angle = 360 * (rpm / 60) * t                                   degrees, for ever
//   swing  angle = amount * sin(2 pi t / period + phase)                  degrees, both ways round the design pose
//   slide  move  = amount * sin(2 pi t / period + phase)                  mm along axis, both ways round the design pose
//   path   optional, swing and slide only: a list of degrees (swing) or mm (slide) spread evenly over one period, first to
//          last, joined by straight lines. It replaces amount and phase. Make the last value equal the first for a smooth
//          loop; if it doesn't, the part jumps back when the period ends (right for an indexing wheel that looks the same).
// phase is in degrees. To keep parts in step, give them the same period, or period = 60 / rpm next to a spin.
// A part named in several entries: list the outer joint first (pan, then tilt). `at` and `axis` are always as designed.
const D = Math.PI / 180
export function amountAt(m, t) {
  if (m.type === 'spin') return m.rpm * 6 * t
  const u = t / m.period
  if (m.path) { const x = (u - Math.floor(u)) * (m.path.length - 1), i = Math.min(m.path.length - 2, Math.floor(x)); return m.path[i] + (m.path[i + 1] - m.path[i]) * (x - i) }
  return m.amount * Math.sin(2 * Math.PI * u + (m.phase || 0) * D)
}
// 4x4 column-major matrix (same layout as M4 in gl.js).
export function matrixAt(m, t) {
  const q = amountAt(m, t), l = Math.hypot(...m.axis) || 1, [x, y, z] = m.axis.map(v => v / l)
  if (m.type === 'slide') return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x * q, y * q, z * q, 1]
  const c = Math.cos(q * D), s = Math.sin(q * D), k = 1 - c, [px, py, pz] = m.at
  const r = [k * x * x + c, k * x * y + s * z, k * x * z - s * y, k * x * y - s * z, k * y * y + c, k * y * z + s * x, k * x * z + s * y, k * y * z - s * x, k * z * z + c]
  return [r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, px - (r[0] * px + r[3] * py + r[6] * pz), py - (r[1] * px + r[4] * py + r[7] * pz), pz - (r[2] * px + r[5] * py + r[8] * pz), 1]
}
const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o }
// { partName: matrix } for every part that moves.
export function poseAt(motion, t) {
  const out = {}
  for (const m of motion) { const M = matrixAt(m, t); for (const n of m.parts) out[n] = out[n] ? mul(out[n], M) : M }
  return out
}
