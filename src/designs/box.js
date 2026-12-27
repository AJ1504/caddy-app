export default {
  id: 'box', name: 'Sensor box', blurb: 'Snap-lid case for a small board and an air sensor.',
  params: [
    { key: 'bl', label: 'Board length', value: 52, min: 34, max: 110, step: 1, unit: 'mm' },
    { key: 'bw', label: 'Board width', value: 28, min: 18, max: 80, step: 1, unit: 'mm' },
    { key: 'under', label: 'Space under board', value: 4, min: 3, max: 12, step: 0.5, unit: 'mm' },
    { key: 'bh', label: 'Space above board', value: 14, min: 13, max: 40, step: 1, unit: 'mm' },
    { key: 'wall', label: 'Wall thickness', value: 2, min: 1.8, max: 3, step: 0.2, unit: 'mm' },
    { key: 'usb', label: 'Port width', value: 12.5, min: 9, max: 14, step: 0.5, unit: 'mm' },
  ],
  code: `const {bl,bw,under:u,bh,wall:t,usb}=p
const bay=7                               // room for the sensor at the far end
const x=bl+3+bay, y=bw+3, L=x+2*t, W=y+2*t, H=t+u+1.6+bh, bx=-bay/2, top=t+u+1.6
let base=box(L,W,H,{r:t+2}).fillet(1.4,'bottom').cut(box(x,y,H,{r:2,at:[0,0,t]}))
base=base.add([[-1,-1],[-1,1],[1,-1],[1,1]].map(([i,j])=>box(5,5,u+.1,{at:[bx+i*(bl/2-1),j*(y/2-2.4),t-.1]})))
const vh=(H-t)*.42, vz=t+2+vh/2, n=Math.floor((x-14)/8)
base=base.cut(slot(usb,7.4,t*4,{at:[-L/2-t,0,top+1.6],axis:'X',angle:90}),
  times(n,i=>slot(vh,2.6,W*2,{at:[(i-(n-1)/2)*8,-W,vz],axis:'Y',angle:90})),
  [-5,0,5].map(q=>slot(vh,2.6,t*4,{at:[L/2-t*2,q,vz],axis:'X'})),
  [-1,1].map(s=>cyl(.6,x*.4,{at:[-x*.2,s*(y/2),H-2.6],axis:'X'})))
let lid=box(L,W,t,{r:t+2,at:[0,0,H]}).chamfer(.8,'top')
lid=lid.add(box(x-.3,y-.3,4.5,{r:1.8,at:[0,0,H-4.4]}).cut(box(x-3.5,y-3.5,8,{r:.8,at:[0,0,H-6]})).cut(box(x,y,2,{at:[0,0,H+.1]})),
  [-1,1].map(s=>cyl(.5,x*.36,{at:[-x*.18,s*(y/2-.15),H-2.6],axis:'X'})))
const board=box(bl,bw,1.6,{r:2,at:[bx,0,t+u]}).add(box(18,Math.min(bw-6,16),3,{at:[bx+bl/2-14,0,top-.1]}), box(7.4,9,3.2,{r:1.2,at:[bx-bl/2+3,0,top-.1]}))
const sensor=box(1.4,15,11.5,{at:[L/2-t-2,0,t+1.5]}).add(box(1,2.6,2.6,{at:[L/2-t-1,0,t+7]}))
return {parts:[
 {name:'Lid',shape:lid,color:'#ffb000',explode:[0,0,34],flip:'X'},
 {name:'Board',shape:board,color:'#1f7a4d',kind:'bought',explode:[0,0,18]},
 {name:'Sensor',shape:sensor,color:'#7a3fb0',kind:'bought',explode:[0,0,26]},
 {name:'Case',shape:base,color:'#f4f1ea',explode:[0,0,0]},
],sim:{snap:[{part:'Lid',force:10}]}}`,
  bom: [
    { name: 'ESP32 dev board', qty: 1, spec: 'ESP32-WROOM type. Sizes vary, so measure yours and set the sliders. With header pins soldered on, set the space under the board to 10 or more', search: 'ESP32 WROOM dev board USB-C' },
    { name: 'BME280 sensor', qty: 1, spec: 'Temperature, humidity and pressure, 3.3 V I2C breakout about 15 x 11.5 mm', search: 'BME280 breakout 3.3V I2C' },
    { name: 'Thin hook-up wire', qty: 1, spec: 'Four short pieces', search: '28 AWG silicone wire kit' },
  ],
  wiring: [['ESP32 3V3', 'BME280 VIN', 'red'], ['ESP32 GND', 'BME280 GND', 'black'], ['ESP32 GPIO21', 'BME280 SDA', 'blue'], ['ESP32 GPIO22', 'BME280 SCL', 'yellow']],
  steps: [
    { add: ['Case'], text: 'Print the case open side up. No supports needed.' },
    { add: ['Board'], text: 'Solder the four sensor wires to the board, then set it on the corner rests with its port facing the opening.' },
    { add: ['Sensor'], text: 'Solder the sensor to its wires and stick it to the end wall, facing the vents, with a bit of double-sided tape.' },
    { add: ['Lid'], text: 'Press the lid down until the ridges click.' },
  ],
  use: [
    { text: 'Power it through the opening at the end.', look: ['Board', 'Case'] },
    { text: 'The sensor sits at the far end by its own vents, so it reads the room and less of the heat from the board.', look: ['Sensor', 'Case'] },
  ],
  learn: ['stiffness', { topic: 'clearance', parts: ['Lid', 'Case'] }, 'bus', 'print'],
}
