// The designs people can open, in shelf order. Each loads only when asked for.
export const designs = [
  { id: 'rover', name: 'Desk rover', blurb: 'A palm-size robot that sees with sonar eyes.', load: () => import('./rover.js') },
  { id: 'gripper', name: 'Servo gripper', blurb: 'One small servo closes two geared fingers that stay parallel.', load: () => import('./gripper.js') },
  { id: 'crank', name: 'Step wheel', blurb: 'Turn the crank and the wheel jumps one step, then locks.', load: () => import('./crank.js') },
  { id: 'clamp', name: 'Headphone hook', blurb: 'Clamps to a desk edge. No drilling.', load: () => import('./clamp.js') },
  { id: 'gears', name: 'Gear reducer', blurb: 'Two gears that mesh, on a plate, with a knob to turn.', load: () => import('./gears.js') },
  { id: 'box', name: 'Sensor box', blurb: 'Snap-lid case for a small board and an air sensor.', load: () => import('./box.js') },
]
