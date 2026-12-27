export default {
  id: 'gripper', name: 'Servo gripper', blurb: 'One small servo closes two geared fingers that stay parallel.',
  params: [
    { key: 'open', label: 'Opening', value: 50, min: 38, max: 70, step: 1, unit: 'mm' },
    { key: 'finger', label: 'Finger length', value: 36, min: 26, max: 60, step: 1, unit: 'mm' },
    { key: 'pad', label: 'Finger height', value: 9, min: 7, max: 16, step: 0.5, unit: 'mm' },
    { key: 'floor', label: 'Base thickness', value: 3.6, min: 3, max: 6, step: 0.2, unit: 'mm' },
  ],
  code: `const {open,finger:F,pad:hz,floor:fl}=p
// Arms swing from 8 degrees (closed) to 50 (open). Drawn half way, at 29
const rad=Math.PI/180, lo=8, hi=50, mid=(lo+hi)/2, amp=(hi-lo)/2, N=16, m=2, a=N*m/2+.05
const len=open/2/(Math.sin(hi*rad)-Math.sin(lo*rad)), d=[8,24], th=5.2
const zg=fl+29.2, zf=zg+th+.1, tip=q=>[-a-len*Math.sin(q*rad),len*Math.cos(q*rad)], c=tip(mid)
// SG90 / MG90S sized servo standing on the base, shaft on the left gear
const sy=-5.5
const servo=box(12.2,22.8,22.7,{at:[-a,sy,fl]}).add(box(12.2,32.2,2.5,{at:[-a,sy,fl+15.9]}).cut([-1,1].map(s=>cyl(1,6,{at:[-a,sy+s*13.9,fl+14]}))), cyl(5.9,4.1,{at:[-a,0,fl+22.6]}), cyl(2.4,3,{at:[-a,0,fl+26.6]}))
const horn=cyl(3.5,3.6,{at:[0,0,fl+27.7]}).cut(cyl(2.45,2.2,{at:[0,0,fl+27.6]})).add(slot(19,5,1.6,{at:[7,0,fl+29.7],angle:0})).rot(90+mid).move(-a,0,0)
// Base: servo cradle and three tall bearing posts
const pivots=[[a,0],[-a+d[0],d[1]],[a-d[0],d[1]]]
let base=box(2*a+30,66,fl,{r:9,at:[0,0,0]}).chamfer(1,'top')
base=base.add([-1,1].map(s=>box(13.6,8,15.9,{r:1,at:[-a,sy+s*15.85,fl-.1]})), pivots.map(([x,y])=>cone(8,5,zg-fl,{at:[x,y,fl-.1]})))
base=base.cut([-1,1].map(s=>cyl(.8,12,{at:[-a,sy+s*13.9,fl+5]})), slot(26,3.6,60,{at:[-a,-32,fl+3.4],axis:'Y'}).and(box(5,70,40,{at:[-a,0,0]})),
  pivots.map(([x,y])=>cyl(1.25,14,{at:[x,y,zg-13]})), [[a+9,-26],[-a-9,-26],[a+9,26],[-a-9,26]].map(([x,y])=>screw(3.4,fl+2,{at:[x,y,-1],head:6.6,headH:2.2})))
// Arms: gear and bar in one piece, drawn along +Y then tilted
const bar=w=>slot(len+w,w,th,{at:[0,len/2,0],angle:90})
const end=cyl(1.25,th+2,{at:[0,len,-1]})
const left=gear(m,N,th).rot(-mid).add(bar(11)).cut(end, cyl(3.8,2.3,{at:[0,0,-.01]}), slot(20,5.6,2.3,{at:[0,7,-.01],angle:90}), cyl(2.8,th+2,{at:[0,0,-1]})).rot(mid).move(-a,0,zg)
const right=gear(m,N,th).rot(180/N+mid).add(bar(11)).cut(end, cyl(1.7,th+2,{at:[0,0,-1]})).rot(-mid).move(a,0,zg)
const link=bar(9).cut(end, cyl(1.7,th+2,{at:[0,0,-1]})).chamfer(.6)
const linkL=link.rot(mid).move(-a+d[0],d[1],zg), linkR=link.rot(-mid).move(a-d[0],d[1],zg)
// Finger, drawn from its rear pivot. xi is the gripping face
const xi=a+len*Math.sin(lo*rad)-.15, yt=d[1]+6+F
let fing=poly([[-6,-6],[4.5,-6.5],[d[0]+7,d[1]-6],[xi-7,d[1]+1],[xi,d[1]+6],[xi,yt],[xi-6,yt],[xi-9,yt-8],[xi-11,d[1]+13],[d[0]-2.5,d[1]+7],[-6.5,5]],hz,{r:2.2})
fing=fing.cut([[0,0],d].map(([x,y])=>screw(3.4,hz+2,{at:[x,y,-1],head:6.4,headH:hz-4.4})), times(Math.floor((F-6)/4),i=>cyl(.8,hz+2,{at:[xi+.35,d[1]+10+i*4,-1]})))
const fL=fing.move(c[0],c[1],zf), fR=fL.mirror('YZ')
const bolt=(x,y,z,l)=>cyl(2.8,1.7,{at:[x,y,z]}).add(cyl(1.2,l+.1,{at:[x,y,z+.1],axis:'-Z'}))
const heads=pivots.map(([x,y])=>bolt(x,y,zg+th+.05,12)), set=join(heads)
const pins=join(bolt(c[0],c[1],zf+5.5,10), bolt(c[0]+d[0],c[1]+d[1],zf+5.5,10))
// Fingers move on an arc without turning
const T=4, n=48, at=i=>tip(mid+amp*Math.sin(i*2*Math.PI/n)), px=times(n+1,i=>at(i)[0]-c[0]), py=times(n+1,i=>at(i)[1]-c[1])
return {parts:[
 {name:'Left finger',shape:fL,color:'#ffb000',explode:[0,0,46],flip:'X'},
 {name:'Right finger',shape:fR,color:'#ffb000',explode:[0,0,46],flip:'X'},
 {name:'Left finger screws',shape:pins,color:'#9fa8b5',kind:'bought',explode:[0,0,66]},
 {name:'Right finger screws',shape:pins.mirror('YZ'),color:'#9fa8b5',kind:'bought',explode:[0,0,66]},
 {name:'Pivot screws',shape:set,color:'#9fa8b5',kind:'bought',explode:[0,0,36]},
 {name:'Drive arm',shape:left,color:'#c8342b',explode:[0,0,24],flip:'X'},
 {name:'Geared arm',shape:right,color:'#c8342b',explode:[0,0,24]},
 {name:'Left link',shape:linkL,color:'#20262e',explode:[0,0,24]},
 {name:'Right link',shape:linkR,color:'#20262e',explode:[0,0,24]},
 {name:'Servo horn',shape:horn,color:'#dfe4ec',kind:'bought',explode:[0,0,15]},
 {name:'Servo',shape:servo,color:'#2f6fd6',kind:'bought',explode:[0,0,8]},
 {name:'Base',shape:base,color:'#f4f1ea',explode:[0,0,-16]},
],motion:[
 {type:'swing',parts:['Drive arm','Servo horn'],axis:'Z',at:[-a,0,0],amount:amp,period:T},
 {type:'swing',parts:['Left link'],axis:'Z',at:[-a+d[0],d[1],0],amount:amp,period:T},
 {type:'swing',parts:['Geared arm'],axis:'Z',at:[a,0,0],amount:-amp,period:T},
 {type:'swing',parts:['Right link'],axis:'Z',at:[a-d[0],d[1],0],amount:-amp,period:T},
 {type:'slide',parts:['Left finger','Left finger screws'],axis:'X',period:T,path:px},
 {type:'slide',parts:['Right finger','Right finger screws'],axis:'-X',period:T,path:px},
 {type:'slide',parts:['Left finger','Left finger screws','Right finger','Right finger screws'],axis:'Y',period:T,path:py},
],sim:{mount:'table',lift:60,controls:[{part:'Left finger',label:'Grip',flip:true,force:8}],
 props:[{kind:'block',size:[open*.4,open*.4,zf+hz+6],at:[0,c[1]+d[1]+6+F/2,0],color:'#dbe5ff'}]}}`,
  bom: [
    { name: 'SG90 or MG90S micro servo', qty: 1, spec: 'Comes with horns and small screws. MG90S has metal gears and lasts longer', search: 'MG90S micro servo' },
    { name: 'M3 x 12 screw', qty: 3, spec: 'Button head, for the three fixed pivots', search: 'M3x12 button head screw' },
    { name: 'M3 x 10 screw', qty: 4, spec: 'Button head, joins the fingers to the arms', search: 'M3x10 button head screw' },
    { name: 'Arduino Uno or Nano', qty: 1, spec: 'Any board that can drive a servo works', search: 'Arduino Nano compatible board' },
    { name: '5 V power supply', qty: 1, spec: '1 A or more, for the servo', search: '5V 2A power supply barrel jack adapter terminal' },
  ],
  wiring: [
    ['5 V supply +', 'Servo red', 'red'], ['5 V supply -', 'Servo brown and Arduino GND', 'black'], ['Arduino pin 9', 'Servo orange', 'orange'],
  ],
  steps: [
    { add: ['Base'], text: 'Print the base with the posts pointing up. No supports needed.' },
    { add: ['Servo'], text: 'Lower the servo between the two blocks with its shaft next to the tall post, wire out through the slot. Fix it with the two screws from its bag.' },
    { add: ['Servo horn', 'Drive arm'], text: 'Glue the single-arm horn into the pocket under the drive arm, trimming it if it is too long. Use code to set the servo to 90 degrees, then push the arm on, leaning out about 30 degrees.' },
    { add: ['Geared arm'], text: 'Set the geared arm on its post, leaning out by the same amount, so the teeth mesh and both sides match.' },
    { add: ['Left link', 'Right link'], text: 'Put a link on each front post, lined up with the arm beside it.' },
    { add: ['Pivot screws'], text: "Screw in the three M3 x 12 screws. Back each off a little so the arms swing freely. Fix the drive arm with the servo's own centre screw." },
    { add: ['Left finger', 'Right finger'], text: 'Lay each finger across its arm and link, screw recesses facing up.' },
    { add: ['Left finger screws', 'Right finger screws'], text: 'Join them with four M3 x 10 screws, just loose enough to turn.' },
  ],
  use: [
    { text: 'The servo turns one gear, and that gear turns the other, so both fingers move together.', moving: true, look: ['Drive arm', 'Geared arm', 'Servo'] },
    { text: 'Each finger rides on two equal links. That keeps the gripping faces parallel at any opening.', moving: true, look: ['Left finger', 'Right finger', 'Left link', 'Right link'] },
    { text: 'Move the servo a few degrees at a time and stop when it touches. Pushing hard against something heats the servo up.', moving: true, look: ['Left finger', 'Right finger'] },
  ],
  learn: ['grip', 'parallel', 'servo', 'print'],
}
