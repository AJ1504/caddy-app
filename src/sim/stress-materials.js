// What parts are made of, for the stress test. Stiffness E and strength in MPa (N/mm2).
//   yield   stress where the material gives, pulled along the layers
//   across  tensile strength between layers (prints split here first)
// Printed numbers are maker's data sheets measured on PRINTED bars (ASTM D3039), flat (XY) and upright (Z):
//   PLA    XY 3250 MPa, yield 52.5, Z break 33.1   https://www.alloys.com.au/Documents/Ultimaker-PLA-TDS-v5.00.pdf
//   PETG   XY 1939 MPa, yield 46.2, Z break 19.0   https://um-support-files.ultimaker.com/materials/2.85mm/tds/PETG/Ultimaker-PETG-TDS-v1.00.pdf
//   ABS    XY 1962 MPa, yield 38.1, Z break 19.0   https://www.alloys.com.au/Documents/Ultimaker-ABS-TDS-v5.00.pdf
//   Nylon  XY 2331 MPa, yield 63.1, Z break 23.0   https://um-support-files.ultimaker.com/materials/2.85mm/tds/NYLON/Ultimaker-Nylon-TDS-v5.00.pdf (dry. Damp nylon is much softer)
//   TPU95A XY 67 MPa, never yields, Z 56 MPa, Z break 6.4   https://um-support-files.ultimaker.com/materials/2.85mm/tds/TPU-95A/TDS-TPU95A-V2.01-250915.pdf
//          TPU stretches instead of yielding, so its limit here is OUR choice: 10% stretch, beyond which this small-stretch method is not valid either.
//   6061-T6  69 GPa, 0.33, yield 270               https://www.makeitfrom.com/material-properties/6061-T6-Aluminum
// Poisson ratios of the plastics are usual handbook values, not from those sheets. They hardly change the answer.
export const materials = {
  PLA: { id: 'PLA', label: 'PLA', E: 3250, nu: 0.35, yield: 52.5, across: 33.1, printed: true },
  PETG: { id: 'PETG', label: 'PETG', E: 1939, nu: 0.38, yield: 46.2, across: 19, printed: true },
  ABS: { id: 'ABS', label: 'ABS', E: 1962, nu: 0.37, yield: 38.1, across: 19, printed: true },
  Nylon: { id: 'Nylon', label: 'Nylon (dry)', E: 2331, nu: 0.39, yield: 63.1, across: 23, printed: true },
  TPU: { id: 'TPU', label: 'TPU 95A', E: 67, nu: 0.45, yield: 6.7, across: 5.6, printed: true, soft: true },
  Aluminium: { id: 'Aluminium', label: 'Aluminium 6061-T6', E: 69000, nu: 0.33, yield: 270, across: 270, printed: false },
}
const alias = { aluminum: 'Aluminium', aluminium: 'Aluminium', 'aluminium 6061': 'Aluminium', 'aluminum 6061': 'Aluminium', 6061: 'Aluminium' }

// Stiffness of infill next to solid plastic. Fit for gyroid from https://www.mdpi.com/2076-3417/12/4/2180 : E/Em = D - (1-D)^0.77 * D^1.2
// Straight-line patterns are stiffer along their lines and softer across them, so this is a middle value.
export const coreStiffness = D => D >= 1 ? 1 : Math.max(0.01, D - (1 - D) ** 0.77 * D ** 1.2)

const num = (v, d, lo, hi) => Number.isFinite(+v) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, +v)) : d
// 'PLA' or { id:'PLA', infill:20, walls:3, line:0.45 } -> everything the solver needs. Your own numbers may override E, nu, yield, across.
export function material(spec = 'PLA') {
  const o = typeof spec === 'string' ? { id: spec } : { ...spec }, want = String(o.id || o.name || 'PLA').toLowerCase()
  const base = Object.values(materials).find(m => m.id.toLowerCase() === want) || materials[alias[want]]
  if (!base && !(o.E > 0 && o.yield > 0)) throw Error(`No material called "${o.id || o.name}". Try ${Object.keys(materials).join(', ')}.`)
  const m = { ...(base || { nu: 0.35, across: o.yield, printed: false }), ...Object.fromEntries(['E', 'nu', 'yield', 'across', 'label', 'printed'].filter(k => o[k] !== undefined).map(k => [k, o[k]])) }
  m.id ??= o.id || 'custom'; m.label ??= m.id; m.nu = num(m.nu, 0.35, 0, 0.47)
  m.infill = m.printed ? num(o.infill, 20, 15, 100) : 100; m.walls = m.printed ? Math.round(num(o.walls, 3, 1, 20)) : 0
  m.skin = m.walls * num(o.line, 0.45, 0.2, 1.2); m.core = coreStiffness(m.infill / 100)
  return m
}
