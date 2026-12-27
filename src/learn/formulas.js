// The sums behind the lessons, in mm, N, g, degrees and seconds. Kept apart so every one can be tested by hand.
const D = Math.PI / 180
export const G = 9.81 // m/s2
export const gearRatio = (driver, driven) => driven / driver
export const centreDistance = (m, a, b) => m * (a + b) / 2
export const wheelTravel = d => Math.PI * d
export const wheelSpeed = (d, rpm) => Math.PI * d * rpm / 60 // mm/s
export const turnRadius = (track, left, right) => right === left ? Infinity : track / 2 * (right + left) / (right - left)
export const tipAngle = (inside, height) => Math.atan2(inside, height) / D
export const bending = ({ grams, span, width, thick, E }) => { const F = grams / 1000 * G, M = F * span, I = width * thick ** 3 / 12; return { F, M, I, stress: 6 * M / (width * thick ** 2), sag: F * span ** 3 / (3 * E * I) } }
// A strip `b` wide and `t` thick, with a rib `rw` wide standing `rh` high on it: second moment of area about its own middle
export const ribbed = (b, t, rw, rh) => { const A = b * t, a = rw * rh, y = (A * t / 2 + a * (t + rh / 2)) / (A + a); return b * t ** 3 / 12 + A * (y - t / 2) ** 2 + rw * rh ** 3 / 12 + a * (t + rh / 2 - y) ** 2 }
export const geneva = (n, centre) => ({ step: 360 / n, moving: 180 - 360 / n, share: 0.5 - 1 / n, pin: centre * Math.sin(Math.PI / n) })
// Where the star wheel is (degrees, 0 to 360/n) for a crank angle measured from the line of centres
export const genevaAngle = (n, crank) => { let v = ((crank + 180) % 360 + 360) % 360 - 180; const e = 90 - 180 / n, s = Math.sin(Math.PI / n), h = 180 / n; return v <= -e ? 0 : v >= e ? 2 * h : Math.atan2(s * Math.sin(v * D), 1 - s * Math.cos(v * D)) / D + h }
export const screwForce = ({ torque, d, pitch, K = 0.2 }) => ({ ideal: 2 * Math.PI * torque / pitch, real: torque / (K * d) })
export const leadAngle = (d, pitch) => Math.atan(pitch / (Math.PI * (d - 0.6495 * pitch))) / D // at the pitch diameter of a metric thread
export const soundSpeed = c => 331.3 + 0.606 * c // m/s in air at c degrees Celsius
export const echoTime = (mm, c = 20) => 2 * mm / soundSpeed(c) // milliseconds
export const batteryHours = (mAh, mA, use = 0.8) => mAh * use / mA
export const servoPulse = deg => 544 + deg * (2400 - 544) / 180 // microseconds, Arduino Servo library defaults
export const wobble = (gap, length) => Math.atan2(2 * gap, length) / D
export const printTime = (grams, layer, { line = 0.45, speed = 50, extra = 1.25, density = 1.24 } = {}) => grams / density * 1000 / (line * layer * speed) * extra / 3600 // hours
export const i2cTime = (bytes, hz = 100000) => bytes * 9 / hz * 1000 // ms: 8 bits and an answer bit each
// Four-bar: ground a-b level, distance d. Link L1 at angle q (from upright) on a, link L2 on b, coupler length d. Returns the coupler's tilt.
export function couplerTilt(d, L1, L2, q) { const ax = -L1 * Math.sin(q * D), ay = L1 * Math.cos(q * D), dx = d - ax, dy = -ay, c = Math.hypot(dx, dy); if (c > d + L2 || c < Math.abs(d - L2)) return null; const k = Math.acos(Math.max(-1, Math.min(1, (d * d + c * c - L2 * L2) / (2 * d * c)))), base = Math.atan2(dy, dx); return (base + k) / D }
