export default {
  id: 'clamp', name: 'Headphone hook', blurb: 'Clamps to a desk edge. No drilling.',
  params: [
    { key: 'desk', label: 'Desk thickness', value: 25, min: 12, max: 45, step: 1, unit: 'mm' },
    { key: 'width', label: 'Hook width', value: 34, min: 24, max: 60, step: 1, unit: 'mm' },
    { key: 'reach', label: 'Hook reach', value: 52, min: 36, max: 80, step: 1, unit: 'mm' },
    { key: 'thick', label: 'Thickness', value: 8, min: 6, max: 12, step: 0.5, unit: 'mm' },
  ],
  code: `const {desk:D,width:W,reach:R,thick:t}=p
const lo=t+4.5, gap=D+10, arm=46, cx=arm-15, up=lo+gap   // lower jaw, opening, jaw length, bolt line
// One closed side profile, rounded, then extruded to width
let frame=poly([[0,-30-t],[t,-30],[t,0],[arm-3,0],[arm,3],[arm,lo],[t,lo],[t,up],[arm,up],[arm,up+t*.7],[arm-10,up+t],[3,up+t],[0,up+t-3],[0,-30],[-R+t,-30],[-R+t,-13],[-R+t-3,-10],[-R,-13],[-R,-30-t+4],[-R+4,-30-t]],W,{axis:'-Y',at:[0,W/2,0],r:2}).chamfer(1)
frame=frame.cut(cyl(4.3,lo+4,{at:[cx,0,-2]}), box(13.3,15.6,8,{at:[cx,0,lo-6.8]}))
const bolt=cyl(3.9,40,{at:[cx,0,-23]}).add(cyl(11,8,{at:[cx,0,-30.9]}).cut(times(10,i=>{const a=i*Math.PI/5;return cyl(1.8,10,{at:[cx+12*Math.cos(a),12*Math.sin(a),-32]})})))
const nut=poly(times(6,i=>[7.5*Math.cos(i*Math.PI/3+Math.PI/6),7.5*Math.sin(i*Math.PI/3+Math.PI/6)]),6.5,{at:[cx,0,lo-6.7]}).cut(cyl(4,9,{at:[cx,0,lo-8]}))
const padZ=Math.max(lo+.3,14), rise=up-D-padZ-6
const pad=cyl(11,6,{at:[cx,0,padZ]}).chamfer(1,'top').cut(cyl(4.15,18.1-padZ,{at:[cx,0,padZ-1]}))
const turns=rise/1.25*360, wave=times(61,i=>(1-Math.cos(i*Math.PI/30))/2)
return {parts:[
 {name:'Frame',shape:frame,color:'#f4f1ea',explode:[0,0,0],flip:'-Y'},
 {name:'M8 nut',shape:nut,color:'#9fa8b5',kind:'bought',explode:[0,0,20]},
 {name:'M8 bolt',shape:bolt,color:'#9fa8b5',kind:'bought',explode:[0,0,-46]},
 {name:'Pad',shape:pad,color:'#ffb000',explode:[0,0,34],flip:'X'},
],motion:[
 {type:'slide',parts:['Pad','M8 bolt'],axis:'Z',period:6,path:wave.map(w=>w*rise)},
 {type:'swing',parts:['M8 bolt'],axis:'Z',at:[cx,0,0],period:6,path:wave.map(w=>w*turns)},
],sim:{mount:'desk',desk:{top:up,thick:D,edge:t+2},controls:[{part:'Pad',label:'Tighten',force:40}]}}`,
  bom: [
    { name: 'M8 x 40 thumb bolt', qty: 1, spec: 'Any knob or wing head works. 40 mm is the threaded part', search: 'M8x40 knob thumb screw' },
    { name: 'M8 hex nut', qty: 1, spec: 'Standard, 13 mm across the flats', search: 'M8 hex nut' },
  ],
  wiring: [],
  steps: [
    { add: ['Frame', 'M8 nut'], text: 'Print the frame lying on its side, which makes the hook strong. Press the nut into the pocket in the lower jaw.' },
    { add: ['M8 bolt'], text: 'Thread the bolt up through the nut from below.' },
    { add: ['Pad'], text: 'Push the pad onto the end of the bolt. It should still turn.' },
  ],
  use: [
    { text: 'Slide the jaws over the desk edge and turn the knob to raise the pad until it grips.', moving: true, look: ['M8 bolt', 'Pad', 'Frame'] },
    { text: 'Hang headphones on the hook below. Hand tight is enough: more can mark the desk or crack the print.', look: ['Frame'] },
  ],
  learn: ['screw', { topic: 'bending', parts: ['Frame'], span: 'reach', thick: 'thick', width: 'width', load: 300 }, { topic: 'layers', parts: ['Frame'] }, 'print'],
}
