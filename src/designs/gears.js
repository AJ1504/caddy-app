export default {
  id: 'gears', name: 'Gear reducer', blurb: 'Two gears that mesh, on a plate, with a knob to turn.',
  params: [
    { key: 'module', label: 'Tooth size (module)', value: 1.5, min: 1.25, max: 3, step: 0.25, unit: 'mm' },
    { key: 'small', label: 'Small gear teeth', value: 14, min: 12, max: 24, step: 1, unit: '' },
    { key: 'big', label: 'Large gear teeth', value: 38, min: 20, max: 60, step: 1, unit: '' },
    { key: 'face', label: 'Gear width', value: 9, min: 5, max: 16, step: 1, unit: 'mm' },
    { key: 'axle', label: 'Axle diameter', value: 5, min: 4, max: 6, step: 0.5, unit: 'mm' },
  ],
  code: `const {module:m,small:A,big:B,face:f,axle:d}=p
const rA=m*A/2, rB=m*B/2, c=rA+rB+.1, z=7, post=d/2-.15
const knob=Math.max(rA*.85,d/2+4), kh=11, W=Math.max(2*d+26,rB*1.15)
// Plate with two posts. The small shoulders keep the gears off the plate
let plate=box(c+W*.62+16,W,5,{r:12,at:[c/2,0,0]}).chamfer(1,'top')
plate=plate.add([0,c].map(x=>cyl(post+2.4,2,{at:[x,0,4.9]})), cyl(post,f+kh-2,{at:[0,0,6]}), cyl(post,f+3,{at:[c,0,6]}))
plate=plate.cut([-1,1].map(s=>screw(3.4,7,{at:[c/2,s*(W/2-7),-1],head:6.6,headH:2.4})))
let a=gear(m,A,f,{bore:d+.3}).rot(180/A)
a=a.add(cyl(knob,kh+.1,{at:[0,0,f-.1]}).cut(cyl(d/2+.15,kh+2,{at:[0,0,f-1]}), times(12,i=>cyl(1.3,kh+2,{at:[(knob+.4)*Math.cos(i*Math.PI/6),(knob+.4)*Math.sin(i*Math.PI/6),f+.6]})))).move(0,0,z)
let b=gear(m,B,f,{bore:d+.3})
const ri=d/2+3.5, ro=rB-1.25*m-2.5, n=ro-ri>9?6:5, hole=Math.min((ro-ri)/2-.6,(ri+ro)/2*Math.sin(Math.PI/n)-1.4)
if(hole>1.5) b=b.cut(times(n,i=>cyl(hole,f+2,{at:[(ri+ro)/2*Math.cos(i*2*Math.PI/n),(ri+ro)/2*Math.sin(i*2*Math.PI/n),-1]})))
b=b.rot(180).move(c,0,z)
return {parts:[
 {name:'Large gear',shape:b,color:'#ffb000',explode:[0,0,30]},
 {name:'Small gear',shape:a,color:'#c8342b',explode:[0,0,48]},
 {name:'Base plate',shape:plate,color:'#f4f1ea',explode:[0,0,0]},
],motion:[
 {type:'spin',parts:['Small gear'],axis:'Z',at:[0,0,0],rpm:24},
 {type:'spin',parts:['Large gear'],axis:'Z',at:[c,0,0],rpm:-24*A/B},
],sim:{mount:'table',controls:[{part:'Small gear',label:'Motor'}]}}`,
  bom: [{ name: 'M3 x 10 screw', qty: 2, spec: 'Button head, to fix the plate down. Double-sided tape works too', search: 'M3x10 button head screw' }],
  wiring: [],
  steps: [
    { add: ['Base plate'], text: 'Print the plate with the posts pointing up, then screw or tape it to a table.' },
    { add: ['Large gear'], text: 'Drop the large gear on its post. It should spin freely.' },
    { add: ['Small gear'], text: 'Lower the small gear onto its post, knob up, and turn it a little until the teeth drop into place.' },
  ],
  use: [
    { text: 'Turn the knob and the large gear follows, slower and stronger.', moving: true },
    { text: 'The speed ratio is just the two tooth counts divided. Change them with the sliders.', moving: true, look: ['Large gear', 'Small gear'] },
  ],
  learn: ['gears', 'torque', 'clearance', 'print'],
}
