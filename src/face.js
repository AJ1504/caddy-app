// Caddy's face. Drawing by visi (MIT, github.com/joshkim456/visi); character, colours and behaviour are Caddy's.
import { createVisi } from 'visi-core/state.js'
import { mount } from 'visi-core/render.js'
export const MOODS = ['calm', 'warm', 'curious', 'unsure', 'delighted', 'startled', 'angry', 'deflated', 'docile', 'disdainful', 'neutral']
export function createFace(canvas, { framing = 'bust', resting = 'warm' } = {}) {
  const v = createVisi({
    head: { from: 'big', width: 1.18, height: 0.98, roundness: 0.25 }, body: 'slight', eyes: { size: 1.35, spacing: 0.95, colour: '#ffffff' }, restingMood: resting, spikiness: 0.18,
    colours: { feelings: { neutral: ['#ffe2a0', '#ffb000', '#f27a1a'], warm: ['#fff0c2', '#ffb938', '#ff7a3c'], calm: ['#d6f0ff', '#7fc0ff', '#ffb95a'], curious: ['#fff3b0', '#ffc22e', '#36c5c0'], delighted: ['#fff6b8', '#ffcf2e', '#ff6d8a'], unsure: ['#e7dcff', '#c0a6ff', '#ffb46b'], deflated: ['#cfd8ec', '#94a9d6', '#c79a7a'], docile: ['#ffeccc', '#f0c08a', '#c9a0b8'], startled: ['#ffffff', '#ffd95a', '#ff5a4a'] } },
  })
  let m = null, target = null, still = matchMedia('(prefers-reduced-motion: reduce)').matches
  try { m = mount(canvas, v, { framing, still }) } catch (e) { console.warn('Avatar needs WebGL', e); canvas.hidden = true }
  return { v, look(t) { target = t; m?.update({ framing, still, target }) }, feel(n, hold) { if (MOODS.includes(n)) v.feel(n, hold ? { hold } : { settleMotion: true }) }, destroy: () => m?.destroy() }
}
