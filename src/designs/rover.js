export default {
  id: 'rover', name: 'Desk rover', blurb: 'A palm-size robot that sees with sonar eyes.',
  params: [
    { key: 'length', label: 'Body length', value: 88, min: 84, max: 130, step: 1, unit: 'mm' },
    { key: 'width', label: 'Body width', value: 66, min: 64, max: 96, step: 1, unit: 'mm' },
    { key: 'height', label: 'Body height', value: 36, min: 34, max: 60, step: 1, unit: 'mm' },
    { key: 'wheel', label: 'Wheel diameter', value: 46, min: 38, max: 64, step: 1, unit: 'mm' },
    { key: 'wall', label: 'Wall thickness', value: 2.4, min: 1.6, max: 3.2, step: 0.2, unit: 'mm' },
    { key: 'corner', label: 'Corner radius', value: 13, min: 5, max: 15, step: 1, unit: 'mm' },
    { key: 'eyes', label: 'Sonar eye spacing', value: 22, min: 22, max: 26, step: 0.5, unit: 'mm' },
  ],
  code: `const {length:L,width:W,height:H,wheel,wall:t,corner:r,eyes}=p
const mx=-L/2+24, az=t+5.1, x0=-L/2+t     // motor line, axle height, inside of the back wall
const inX=L-2*t, inY=W-2*t, eyeZ=H-14, usbZ=23.2, drop=wheel/2-az, sx=L/2-20, rec=Math.min(.6,t-1.2)   // rec: depth of the seat for the skid
const posts=[[-14,-15],[-14,15],[14,-15],[14,15]].map(([x,y])=>[mx+x,y])

// Tray: hollow body, posts for the deck, ribs that hold the motors, rings round the eyes
let tray=box(L,W,H,{r}).cut(box(inX,inY,H,{r:Math.max(r-t,1),at:[0,0,t]})).fillet(2.5,'bottom')
tray=tray.add(posts.map(([x,y])=>cyl(2.6,18.1-t,{at:[x,y,t-.1]})),
  [-1,1].flatMap(s=>[-7,7].map(x=>box(1.6,18.1,6.2,{at:[mx+x,s*(W/2-t-8.95),t-.1]}))),
  [-1,1].map(s=>cyl(10.2,2.4,{at:[L/2-1.2,s*eyes/2,eyeZ],axis:'X'})))
tray=tray.cut(posts.map(([x,y])=>cyl(.8,9,{at:[x,y,9.5]})),
  cyl(2.3,W+10,{at:[mx,-W/2-5,az],axis:'Y'}),
  [-1,1].map(s=>cyl(8.25,12,{at:[L/2-8,s*eyes/2,eyeZ],axis:'X'})),
  slot(12.6,7.6,t*3,{at:[-L/2-t,0,usbZ],axis:'X',angle:90}),
  cyl(7.25,1+rec,{at:[sx,0,-1]}))

const dl=44.5, dx=x0+1.4+dl/2
const deck=box(dl,38,2,{r:4,at:[dx,0,18]}).cut(posts.map(([x,y])=>cyl(1.2,4,{at:[x,y,17]})), [-1,1].map(s=>slot(12,4,4,{at:[x0+24,s*14,17]})))

// Lid with a lip that drops inside the tray, and vents over the boards
const lr=Math.max(r-t-.2,.5), li=box(inX-4,inY-4,14,{r:Math.max(lr-1.8,.5),at:[0,0,H-10]})
let lid=box(L,W,7,{r,at:[0,0,H]}).cut(li).fillet(3.5,'top').add(box(inX-.4,inY-.4,4.2,{r:lr,at:[0,0,H-3.2]}).cut(li.move(0,0,2)))
lid=lid.cut(times(6,i=>slot(26,2.6,12,{at:[mx-8+i*6.5,0,H+1],angle:90})))

// Wheel, tyre and motor are drawn once, lying down, then stood up on each side
const D=(rad,flat)=>{const a=Math.acos(flat/rad);return times(25,i=>{const q=Math.PI/2+a+i*(2*Math.PI-2*a)/24;return [rad*Math.cos(q),rad*Math.sin(q)]})}
const R=wheel/2, Rr=R-3, mid=(3+Rr)/2, hr=Math.min((Rr-9.4)/2-.7,mid*.5-1.2)
const ring=(n,rad)=>times(n,i=>[rad*Math.cos(i*2*Math.PI/n),rad*Math.sin(i*2*Math.PI/n)])
const hub=cyl(Rr+1,9).cut(poly(D(1.55,1.05),11,{at:[0,0,-1]}), ring(6,mid).map(([x,y])=>cyl(hr,11,{at:[x,y,-1]})),
  spin([[Rr+1.5,-.5],[Rr,1],[Rr,8],[Rr+1.5,9.5],[Rr+3,9.5],[Rr+3,-.5]]), tube(Rr-2.8,6,4,{at:[0,0,5.5]}))
const lug=times(80,i=>{const q=(i+(i%4==0||i%4==3?.22:0)*(i%4?-1:1))*Math.PI/40, w=i%4==0||i%4==3?R-1.3:R;return [w*Math.cos(q),w*Math.sin(q)]})
const tyre=poly(lug,9).cut(spin([[0,-1],[Rr+1.05,-1],[Rr+1.05,0],[Rr+.05,1],[Rr+.05,8],[Rr+1.05,9],[Rr+1.05,10],[0,10]]))
const motor=box(12,10,9,{at:[0,0,-9]}).add(cyl(6,15.1,{at:[0,0,-24]}).and(box(12,10,16,{at:[0,0,-24]})), poly(D(1.5,1),10.1,{at:[0,0,-.1]}))
const side=(o,s,y)=>o.rot(-90*s,'X').move(mx,s*y,az), wy=W/2+1.2, my=W/2-t-.3

const skid=cyl(7,drop-6.9+rec,{at:[sx,0,rec-.1],axis:'-Z'}).add(ball(7,{at:[sx,0,7-drop]}).and(box(20,20,20,{at:[sx,0,-13-drop]})))
const sf=L/2+1.6-12   // front face of the sonar board: its cans are 12 mm deep
const sonar=box(1.6,eyes+18,18,{at:[sf-.8,0,eyeZ-9]}).add([-1,1].map(s=>cyl(8,12.1,{at:[sf-.1,s*eyes/2,eyeZ],axis:'X'})))
const battery=box(20,50,5.4,{r:1.5,at:[L/2-24.5,0,t+.3]})
const brain=box(21,17.8,1.2,{r:2,at:[x0+12,0,20.4]}).add(box(12,12,1.8,{at:[x0+15,0,21.5]}), box(7.4,9,3.2,{r:1.2,at:[x0+4,0,21.5]}))
const driver=box(18.5,16,1.4,{at:[x0+33.6,0,20.4]}).add(box(5,6.5,1.2,{at:[x0+33.6,0,21.7]}))

return {parts:[
  {name:'Lid',shape:lid,color:'#f4f1ea',explode:[0,0,86],flip:'X'},
  {name:'Controller',shape:brain,color:'#20262e',kind:'bought',explode:[0,0,62]},
  {name:'Motor driver',shape:driver,color:'#c8342b',kind:'bought',explode:[0,0,62]},
  {name:'Deck',shape:deck,color:'#ffb000',explode:[0,0,42]},
  {name:'Battery',shape:battery,color:'#9fb4c9',kind:'bought',explode:[14,0,38]},
  {name:'Sonar eyes',shape:sonar,color:'#d5dbe3',kind:'bought',explode:[52,0,14]},
  {name:'Left motor',shape:side(motor,1,my),color:'#c9a24a',kind:'bought',explode:[0,0,26]},
  {name:'Right motor',shape:side(motor,-1,my),color:'#c9a24a',kind:'bought',explode:[0,0,26]},
  {name:'Tray',shape:tray,color:'#f4f1ea',explode:[0,0,-12]},
  {name:'Left wheel',shape:side(hub,1,wy),color:'#ffb000',explode:[0,34,-12],flip:'-Y'},
  {name:'Right wheel',shape:side(hub,-1,wy),color:'#ffb000',explode:[0,-34,-12],flip:'Y'},
  {name:'Left tyre',shape:side(tyre,1,wy),color:'#20262e',explode:[0,54,-12],flip:'-Y'},
  {name:'Right tyre',shape:side(tyre,-1,wy),color:'#20262e',explode:[0,-54,-12],flip:'Y'},
  {name:'Nose skid',shape:skid,color:'#ffb000',explode:[0,0,-38],flip:'X'},
],motion:[
  {type:'spin',parts:['Left wheel','Left tyre'],axis:'Y',at:[mx,0,az],rpm:26},
  {type:'spin',parts:['Right wheel','Right tyre'],axis:'Y',at:[mx,0,az],rpm:26},
],sim:{drive:'stick',rpm:100}}`,
  bom: [
    { name: 'Seeed XIAO ESP32C3', qty: 1, spec: 'Controller with Wi-Fi, USB-C and a LiPo charger on board', search: 'Seeed XIAO ESP32C3' },
    { name: 'DRV8833 motor driver', qty: 1, spec: 'Small breakout, about 18.5 x 16 mm', search: 'DRV8833 breakout board' },
    { name: 'N20 gear motor', qty: 2, spec: '6 V, about 100 rpm, 3 mm D-shaft 10 mm long', search: 'N20 gear motor 6V 100rpm' },
    { name: 'RCWL-1601 sonar', qty: 1, spec: 'Runs on 3.3 V. Measure the eye spacing and set the slider: 22 mm on most, 26 mm on HC-SR04 size boards', search: 'RCWL-1601 ultrasonic sensor 3.3V' },
    { name: 'LiPo cell 502050', qty: 1, spec: '3.7 V, about 500 mAh, with protection circuit and leads', search: '502050 lipo battery 3.7V protected' },
    { name: 'JST-PH 2-pin plug and socket leads', qty: 1, spec: 'The battery plug doubles as the off switch. Check that red meets red', search: 'JST PH 2 pin connector leads pair' },
    { name: 'Self-tapping screw M2 x 6', qty: 4, spec: 'Holds the deck to the posts', search: 'M2x6 self tapping screws' },
    { name: 'Thin hook-up wire', qty: 1, spec: '28 AWG, a few colours', search: '28 AWG silicone wire kit' },
    { name: 'TPU filament', qty: 1, spec: 'For the two tyres only, a few grams. Wide rubber bands also work', search: 'TPU 95A filament 1.75mm' },
  ],
  wiring: [
    ['Battery + (through the plug)', 'XIAO BAT+ and driver VM', 'red'], ['Battery - (through the plug)', 'XIAO BAT- and driver GND', 'black'],
    ['XIAO D1', 'Driver AIN1', 'yellow'], ['XIAO D2', 'Driver AIN2', 'yellow'], ['XIAO D3', 'Driver BIN1', 'green'], ['XIAO D10', 'Driver BIN2', 'green'],
    ['XIAO 3V3', 'Driver SLP (or EEP) and sonar VCC', 'red'], ['XIAO D4', 'Sonar TRIG', 'blue'], ['XIAO D5', 'Sonar ECHO', 'white'], ['XIAO GND', 'Sonar GND and driver GND', 'black'],
    ['Driver AO1, AO2', 'Left motor', 'orange'], ['Driver BO1, BO2', 'Right motor', 'orange'],
  ],
  steps: [
    { add: ['Tray', 'Nose skid'], text: 'Glue the skid into the round recess under the front of the tray.' },
    { add: ['Left motor', 'Right motor'], text: 'Solder two wires to each motor. Lower it between the ribs, slide the shaft out through the side hole and fix it with a dab of hot glue.' },
    { add: ['Sonar eyes'], text: 'Solder four thin wires straight to the sonar, then push its eyes through the nose from inside.' },
    { add: ['Battery'], text: 'Lay the battery flat behind the sonar with double-sided tape. Leave it unplugged and never press or bend it.' },
    { add: ['Deck'], text: 'Bring the wires up through the slots, then screw the deck to the four posts with M2 x 6 screws.' },
    { add: ['Controller', 'Motor driver'], text: 'Solder the battery wires to the BAT pads under the XIAO. Tape both boards down with the USB port facing the back, and wire them as listed. Check plus and minus twice before you plug the battery in.' },
    { add: ['Left wheel', 'Right wheel'], text: 'Line up the flat of each shaft and press the wheels on. Leave about 1 mm between wheel and body.' },
    { add: ['Left tyre', 'Right tyre'], text: 'Stretch a tyre over each wheel until it drops between the two lips.' },
    { add: ['Lid'], text: 'Press the lid on. The lip holds it, and it lifts off when you need the battery plug.' },
  ],
  use: [
    { text: 'The two motors turn the rear wheels. Equal speed drives it straight.', moving: true, look: ['Left wheel', 'Left tyre', 'Right wheel', 'Right tyre'] },
    { text: 'The nose skid slides, so slowing one wheel steers it.', moving: true, look: ['Nose skid', 'Left wheel', 'Right wheel', 'Left tyre', 'Right tyre'] },
    { text: 'The sonar eyes time an echo to measure how far away a wall is.', look: ['Sonar eyes'] },
    { text: 'Charge it through the USB-C opening at the back, with the battery plugged in and someone nearby.', look: ['Controller', 'Battery'] },
  ],
  learn: ['wheel', 'steering', 'sonar', 'tipping', 'battery'],
}
