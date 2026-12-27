export default {
  id: 'crank', name: 'Step wheel', blurb: 'Turn the crank and the wheel jumps one step, then locks.',
  params: [
    { key: 'steps', label: 'Steps per turn', value: 6, min: 4, max: 8, step: 1, unit: '' },
    { key: 'gap', label: 'Distance between axles', value: 48, min: 46, max: 64, step: 1, unit: 'mm' },
    { key: 'thick', label: 'Wheel thickness', value: 6, min: 5, max: 10, step: 0.5, unit: 'mm' },
    { key: 'play', label: 'Clearance', value: 0.3, min: 0.2, max: 0.5, step: 0.05, unit: 'mm' },
  ],
  code: `const {steps:N,gap:C,thick:f,play:g}=p
// Geneva drive: a pin on the driver kicks the wheel round, a round lock holds it still in between
const h=Math.PI/N, a=C*Math.sin(h), b=C*Math.cos(h), pin=2.5, lock=a-3*pin, disc=a+pin+2.5, bt=6, zd=2.7, zw=6.6
const dir=(r,q)=>[r*Math.cos(q),r*Math.sin(q)], rest=Math.PI
// Wheel, drawn round its own centre: N slots for the pin, N hollows for the lock
let wheel=cyl(b,f)
wheel=wheel.cut(times(N,i=>{const q=rest+h+i*2*h, s=C-a-pin-g, e=b+8;return slot(e-s,2*(pin+g),f+2,{at:[...dir((s+e)/2,q),-1],angle:q*180/Math.PI})}),
  times(N,i=>cyl(lock+g,f+2,{at:[...dir(C,rest+i*2*h),-1]})), cyl(3.5+g/2,f+2,{at:[0,0,-1]}))
const well=(7+C-lock-g)/2
wheel=wheel.cut(times(N,i=>cyl(3.2,2.2,{at:[...dir(well,rest+i*2*h),f-2]}))).move(C,0,zw)
const mark=cyl(3.1,4,{at:[...dir(well,N%2?h:0),zw+f-2]}).chamfer(.8,'top').move(C,0,0)
// Driver: a disc that turns in a round pocket in the base, a pin, lock with a bite taken out so the wheel can pass
const s=Math.min(10,lock*.78), sx=lock*.42, top=zw+f+.6
let driver=cyl(disc,zw-zd-.3,{at:[0,0,zd]}).chamfer(.4,'bottom')
driver=driver.add(cyl(pin,zw+f-zd-.2,{at:[-a,0,zd+.1]}).chamfer(.5,'top'),
  cyl(lock,top-zd-1,{at:[0,0,zd+1]}).cut(cyl(b*lock/a+g,f+20,{at:[-C*lock/a,0,zd+3]})), box(s,s,top-zd+4,{r:1,at:[sx,0,zd+1]}))
const reach=C-16
let handle=slot(reach-sx+19,19,5,{at:[(sx+reach)/2,0,top+.1]}).chamfer(.8).add(cyl(5,20,{at:[reach,0,top+3]}).fillet(2,'top')).cut(box(s+.3,s+.3,9,{at:[sx,0,top-1]}))
// Base: a bar with two bearings and a pointer that shows the step
const q=N%2?h:0, arm=b+9, pz=zw+f, turnTo=o=>o.rot(q*180/Math.PI).move(C,0,0)
let base=cyl(disc+3.6,bt).add(box(C,40,bt,{at:[C/2,0,0]}), cyl(20,bt,{at:[C,0,0]}), turnTo(box(arm,16,bt,{r:5,at:[arm/2,0,0]}))).chamfer(1,'top')
base=base.cut(cyl(disc+g,bt,{at:[0,0,zd-.1]}))
base=base.add(cyl(6.5,zw-bt,{at:[C,0,bt-.1]}), cyl(3.5,f+.8,{at:[C,0,zw-.6]}), turnTo(poly([[arm-6.5,0],[arm-1.5,-4],[arm-1.5,4]],pz-bt+.1,{at:[0,0,bt-.1],r:.8})))
base=base.cut(cyl(1.25,9,{at:[C,0,zw+f-7.7]}), [-1,1].map(i=>screw(3.4,bt+2,{at:[C,i*13.5,-1],head:6.6,headH:2.6})))
const cap=cyl(4.5,.8,{at:[C,0,zw+f+.25]}).add(cyl(2.85,1.7,{at:[C,0,zw+f+1]}), cyl(1.2,8,{at:[C,0,zw+f-6.9]}))
// The wheel only moves while the pin is in a slot
const n=80, T=5, path=times(N*n+1,i=>{const turn=Math.floor(i/n), v=(i%n)/n*2*Math.PI-Math.PI, e=Math.PI/2-h
  const w=v<=-e?0:v>=e?2*h:Math.atan2(a*Math.sin(v),C-a*Math.cos(v))+h;return -(turn*2*h+w)*180/Math.PI})
return {parts:[
 {name:'Handle',shape:handle,color:'#c8342b',explode:[0,0,66]},
 {name:'Screw and washer',shape:cap,color:'#9fa8b5',kind:'bought',explode:[0,0,74]},
 {name:'Marker',shape:mark,color:'#c8342b',explode:[0,0,56]},
 {name:'Wheel',shape:wheel,color:'#ffb000',explode:[0,0,40]},
 {name:'Driver',shape:driver,color:'#20262e',explode:[0,0,20]},
 {name:'Base',shape:base,color:'#f4f1ea',explode:[0,0,0]},
],motion:[
 {type:'spin',parts:['Driver','Handle'],axis:'Z',at:[0,0,0],rpm:60/T},
 {type:'swing',parts:['Wheel','Marker'],axis:'Z',at:[C,0,0],period:N*T,path},
],sim:{mount:'table',controls:[{part:'Handle',label:'Crank'}]}}`,
  bom: [
    { name: 'M3 x 8 screw', qty: 1, spec: 'Button head. It bites straight into the plastic post', search: 'M3x8 button head screw' },
    { name: 'M3 wide washer', qty: 1, spec: '9 mm across, keeps the wheel on its post', search: 'M3 penny washer 9mm' },
    { name: 'M3 x 10 screw', qty: 2, spec: 'Optional, to fix the base to a board', search: 'M3x10 button head screw' },
  ],
  wiring: [],
  steps: [
    { add: ['Base'], text: 'Set the base on a table with the round pocket facing up.' },
    { add: ['Driver'], text: 'Drop the driver into the pocket, pin up. It should turn freely. A drop of oil helps.' },
    { add: ['Wheel'], text: 'Turn the driver so its pin points away from the post, then slide the wheel on with one hollow hugging the driver.' },
    { add: ['Screw and washer'], text: 'Screw the washer down onto the post. Stop when it touches: the wheel must still turn.' },
    { add: ['Marker'], text: 'Press the marker into any of the small wells.' },
    { add: ['Handle'], text: 'Press the handle onto the square stub. Add a drop of glue if it feels loose.' },
  ],
  use: [
    { text: 'Turn the crank steadily. The pin slips into a slot and swings the wheel one step.', moving: true, look: ['Driver', 'Wheel', 'Handle'] },
    { text: 'Between steps the round lock sits in a hollow, so the wheel cannot drift. Film projectors moved film this way.', moving: true, look: ['Wheel', 'Driver', 'Marker'] },
    { text: 'Change the number of steps with the slider and watch the slots redraw.', look: ['Wheel'] },
  ],
  learn: ['geneva', 'crank', 'clearance', 'print'],
}
