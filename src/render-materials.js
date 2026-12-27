// What a part is made of, guessed from its name, kind and colour. part.material overrides it: one of the names below,
// or an object with any of {rough, metal, coat, grain, layer}.
// rough 0 mirror .. 1 chalk, metal 0..1, coat 0..1 (clear gloss on top)
// grain: 0 none, 1 printed layers, 2 turned metal, 3 wrinkled film, 4 rubber. layer: print layer height in mm.
export const MATERIALS = {
  printed: { rough: .5, metal: 0, coat: 0, grain: 1, layer: .2 }, satin: { rough: .42, metal: 0, coat: 0, grain: 0 }, matte: { rough: .72, metal: 0, coat: 0, grain: 0 }, gloss: { rough: .3, metal: 0, coat: 1, grain: 0 },
  rubber: { rough: .8, metal: 0, coat: 0, grain: 4 }, metal: { rough: .3, metal: 1, coat: 0, grain: 2 }, polished: { rough: .14, metal: 1, coat: 0, grain: 0 }, can: { rough: .42, metal: .82, coat: 0, grain: 2 },
  board: { rough: .46, metal: 0, coat: .8, grain: 0 }, film: { rough: .4, metal: 0, coat: .55, grain: 3 }, wood: { rough: .78, metal: 0, coat: 0, grain: 0 },
}
const any = s => new RegExp(`\\b(?:${s})s?\\b`, 'i')
const RUBBER = any('tyre|tire|rubber|grip|gasket|o-?ring|seal|belt|bumper|foot|feet|tpu'), PAD = any('pad')
const CELL = any('battery|batterie|lipo|cell|18650'), BOARD = any('board|controller|driver|pcb|esp32|arduino|pico|xiao|module|receiver|charger|breakout|sensor'), CAN = any('sonar|motor|ultrasonic|solenoid|gearmotor|heat ?sink')
const STEEL = any('screw|bolt|nut|washer|bearing|shaft|rod|axle|spring|pin|magnet|rail|standoff|insert|bracket|hinge|steel|metal|aluminium|aluminum|brass|copper|chrome'), SAYS = any('steel|metal|aluminium|aluminum|brass|copper|chrome'), SHINY = any('lens|glass|screen|display|acrylic|led|oled|lcd|mirror')
export function materialOf(p) {
  const n = `${p.name || ''} ${p.id || ''}`, own = p.material, bought = p.kind === 'bought'
  if (typeof own === 'string' && MATERIALS[own]) return { ...MATERIALS[own] }
  const guess = p.id && !p.name ? 'satin' : bought ? (CELL.test(n) ? 'film' : BOARD.test(n) ? 'board' : RUBBER.test(n) || PAD.test(n) ? 'rubber' : STEEL.test(n) ? 'metal' : CAN.test(n) ? 'can' : SHINY.test(n) ? 'gloss' : 'satin') : RUBBER.test(n) ? 'rubber' : SAYS.test(n) ? 'metal' : 'printed'
  return { ...MATERIALS[guess], ...(own && typeof own === 'object' ? own : null) }
}
// Which way the layers stack (or a turned part was turned), in the part's own axes.
export function grainAxis(p, m) {
  if (m.grain === 1) return /X/.test(p.flip || '') && p.flip !== 'X' ? [1, 0, 0] : /Y/.test(p.flip || '') ? [0, 1, 0] : [0, 0, 1]
  const s = [0, 1, 2].map(i => p.box.max[i] - p.box.min[i]), round = [0, 1, 2].find(i => Math.abs(s[(i + 1) % 3] - s[(i + 2) % 3]) < .06 * Math.max(...s) && Math.abs(s[i] - s[(i + 1) % 3]) > .02 * Math.max(...s)), k = round ?? s.indexOf(Math.max(...s))
  return [+(k === 0), +(k === 1), +(k === 2)]
}
// Bare metal colours picked on screen are darker than the real thing: lift them to a believable reflectance.
export function metalTint(rgb) { const m = Math.max(...rgb), k = m < .84 ? .84 / Math.max(m, .3) : 1; return rgb.map(v => Math.min(1, v * k)) }
