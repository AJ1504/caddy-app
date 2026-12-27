// GLSL for src/render.js. World space, Z up, mm. Light is worked out in linear colour; scene targets are sRGB textures,
// so blending, antialiasing and averaging are linear too. Paper, grid and ink are drawn in plain sRGB so the blueprint
// blue lands on screen exactly as specified.
const V = '#version 300 es\n', H = V + 'precision highp float;precision highp int;precision highp sampler2D;precision highp sampler2DShadow;\n'
const n3 = v => { const l = Math.hypot(...v); return v.map(x => x / l) }, cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], g3 = v => `vec3(${v.map(x => x.toFixed(5)).join()})`
// Studio: a key softbox up and to the left of the opening view, a cool strip on the other side. Both stay put in the world.
export const KEY = n3([-0.24, -0.58, 1]), SPREAD = 0.17
const SIDE = n3([0.95, 0.35, 0.42]), axes = c => { const x = n3(cr([0, 0, 1], c)); return [x, cr(c, x)] }, [KX, KY] = axes(KEY), [SX, SY] = axes(SIDE)

const COMMON = `
uniform vec3 paper,deep;uniform vec2 vp;uniform vec4 flatBg;
vec3 lin(vec3 c){c=max(c,0.);return mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));}
vec3 enc(vec3 c){c=clamp(c,0.,1.);return mix(c*12.92,1.055*pow(max(c,1e-6),vec3(1./2.4))-.055,step(.0031308,c));}
float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
vec3 sheet(vec2 uv){if(flatBg.a>.5)return flatBg.rgb;vec2 p=uv-vec2(.46,.66);p.x*=vp.x/vp.y;float d=length(p);vec3 c=mix(paper*1.16+vec3(.03,.05,.07),paper,smoothstep(0.,.62,d));return mix(c,deep,smoothstep(.5,1.5,d));}
`
// Rectangular lights blurred by roughness (s), which also dims them once the blur is wider than the light.
const STUDIO = `
uniform vec3 back;
const vec3 KEY=${g3(KEY)},SIDE=${g3(SIDE)};
float edge(float p,float h,float s){return smoothstep(-s,s,h-p)-smoothstep(-s,s,-h-p);}
float panel(vec3 r,vec3 c,vec3 x,vec3 y,vec2 h,float s){float d=dot(r,c);if(d<.05)return 0.;return edge(dot(r,x)/d,h.x,s)*edge(dot(r,y)/d,h.y,s)*smoothstep(.05,.3,d);}
vec3 studio(vec3 r,float rough){float s=.025+rough*rough*1.5+rough*.12;
vec3 sky=mix(vec3(.50,.56,.68),vec3(.24,.29,.42),smoothstep(-.1,1.,r.z)),low=mix(lin(paper)*.24+vec3(.10,.105,.12),lin(paper)*.17+vec3(.30,.315,.35),smoothstep(-.75,0.,r.z));
vec3 c=mix(low,sky,smoothstep(-.06-s*.5,.06+s*.5,r.z));
c+=vec3(1.,.975,.94)*3.4*panel(r,KEY,${g3(KX)},${g3(KY)},vec2(.55,.38),s);
c+=vec3(.80,.89,1.)*1.7*panel(r,SIDE,${g3(SX)},${g3(SY)},vec2(.22,.85),s);
c+=vec3(.93,.96,1.)*1.25*panel(r,back,vec3(-back.y,back.x,0.)/max(length(back.xy),1e-3),normalize(vec3(-back.xy*back.z/max(length(back.xy),1e-3),length(back.xy))),vec2(1.1,.24),s);
return c;}
// GGX split-sum fit (Karis)
vec3 brdf(vec3 F0,float rough,float nv){vec4 r=rough*vec4(-1.,-.0275,-.572,.022)+vec4(1.,.0425,1.04,-.04);float a=min(r.x*r.x,exp2(-9.28*nv))*r.x+r.y;vec2 ab=vec2(-1.04,1.04)*a+r.zw;return F0*ab.x+ab.y;}
// Khronos PBR Neutral: leaves colours alone, only rolls off highlights
vec3 tone(vec3 c){float x=min(c.r,min(c.g,c.b)),o=(x<.08?x-6.25*x*x:.04)*.5;c-=o;float p=max(c.r,max(c.g,c.b));if(p<.76)return max(c,0.);float q=1.-.0576/(p-.52);c*=q/p;return mix(c,vec3(q),1.-1./(.15*(p-q)+1.));}
`
// Two depth maps: the key light and, while a still picture refines, one random patch of sky per frame.
const SHADOW = `
uniform sampler2D kRaw;uniform sampler2DShadow kCmp,dCmp;uniform mat4 kM,dM;uniform vec4 kS,dS;uniform vec3 kL,dL;uniform float acc,shOn,turn;uniform int taps;
vec2 slope(mat4 X,vec4 S,vec3 N,float nl){return vec2(dot(N,vec3(X[0][0],X[1][0],X[2][0]))*S.x*S.x,dot(N,vec3(X[0][1],X[1][1],X[2][1]))*S.y*S.y)/(max(nl,.12)*S.z);}
bool off(vec3 q){return q.x<=0.||q.y<=0.||q.x>=1.||q.y>=1.;}
float pcf(sampler2DShadow m,vec3 q,vec2 g,vec4 S,float rad,int n,float rot){float s=0.,b=S.w*1.1/S.z,lim=rad*6./S.z;
for(int i=0;i<n;i++){float a=rot+float(i)*2.39996;vec2 o=vec2(cos(a),sin(a))*sqrt((float(i)+.5)/float(n))*rad/S.xy;s+=textureLod(m,vec3(q.xy+o,clamp(q.z+clamp(dot(g,o),-lim,lim)-b,0.,.99999)),0.);}return s/float(n);}
float keyVis(vec3 w,vec3 N,float nl,vec2 fc){if(shOn<.5)return 1.;vec3 q=(kM*vec4(w+N*kS.w*1.2,1.)).xyz;if(off(q))return 1.;vec2 g=slope(kM,kS,N,nl);float rot=(ign(fc)+turn)*6.2832;
if(acc>.5)return pcf(kCmp,q,g,kS,max(kS.w*1.8,q.z*kS.z*.028),6,rot);
float far=clamp(q.z*kS.z*${SPREAD.toFixed(3)},kS.w*3.,min(kS.x,kS.y)*.1),sum=0.,hit=0.,lim=far*6./kS.z,b=kS.w*1.4/kS.z;
for(int i=0;i<taps;i++){float a=rot+float(i)*2.39996;vec2 o=vec2(cos(a),sin(a))*sqrt((float(i)+.5)/float(taps))*far/kS.xy;float z=q.z+clamp(dot(g,o),-lim,lim)-b,d=textureLod(kRaw,q.xy+o,0.).r;if(d<z){sum+=z-d;hit+=1.;}}
if(hit<.5)return 1.;return pcf(kCmp,q,g,kS,clamp(sum/hit*kS.z*${SPREAD.toFixed(3)},kS.w*1.5,far),taps+4,rot);}
float skyVis(vec3 w,vec3 N,float nl,vec2 fc){if(acc<.5||shOn<.5||nl<=0.)return 1.;vec3 q=(dM*vec4(w+N*dS.w*1.5,1.)).xyz;if(off(q))return 1.;return pcf(dCmp,q,slope(dM,dS,N,nl),dS,clamp(q.z*dS.z*.10,dS.w*2.5,min(dS.x,dS.y)*.12),8,(ign(fc+17.)+turn)*6.2832);}
`
export const QUAD = V + 'out vec2 uv;void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;uv=p;gl_Position=vec4(p*2.-1.,0.,1.);}'

export const PART_V = V + `layout(location=0) in vec3 P;layout(location=1) in vec3 N;layout(location=2) in vec3 D;layout(location=3) in vec4 K;
uniform mat4 VP,M;uniform float bend;uniform vec2 mirror;out vec3 n,wp,lp;out vec4 k;
void main(){vec4 w=M*vec4(P+D*bend,1.);wp=w.xyz;lp=P;n=mat3(M)*N;k=K;w.z=mix(w.z,2.*mirror.y-w.z,mirror.x);gl_Position=VP*w;}`

// defines: CUT when a section plane is active, LITE for the mirror image in the floor
export const partF = def => H + def + COMMON + STUDIO + (/LITE/.test(def) ? '' : SHADOW) + `
in vec3 n,wp,lp;in vec4 k;uniform vec3 color,eye;uniform mat4 M;uniform float fill,glow,sil,grade;uniform vec4 mat,lay,clip,room;uniform vec2 mirror;out vec4 o;
float h1(float x){return fract(sin(x*127.1)*43758.5453);}float n1(float x){float i=floor(x),f=x-i;return mix(h1(i),h1(i+1.),f*f*(3.-2.*f));}
void main(){
#ifdef CUT
if(dot(wp,clip.xyz)>clip.w)discard;
#endif
#ifdef LITE
if(wp.z<mirror.y-.02)discard;
#endif
vec3 N=normalize(n);bool inside=!gl_FrontFacing;if(inside)N=-N;vec3 G=N,V=normalize(eye-wp);
float nv0=dot(G,V),edgeN=fwidth(nv0),rough=mat.x,metal=mat.y,coat=mat.z;vec3 base=lin(mix(color,k.rgb,k.a)),bg=lin(sheet(gl_FragCoord.xy/vp));
#ifndef LITE
// finishes, each fading out before it could shimmer
int grain=int(mat.w+.5);if(grain>0&&k.a<.5){vec3 ax=mat3(M)*lay.xyz;float al=dot(N,ax),h=dot(lp,lay.xyz);
if(grain==1){h/=lay.w;float f=fwidth(h),v=smoothstep(.36,.10,f)*smoothstep(1.,.75,abs(al)),c=cos(h*6.28318);N=normalize(N+ax*c*.075*v);base*=1.-.035*v*(.5-.5*c);
float u=dot(lp,lay.yzx+lay.zxy)*1.68,fu=fwidth(u),w=smoothstep(.5,.16,fu)*smoothstep(.96,.995,abs(al));N=normalize(N+mat3(M)*(lay.yzx+lay.zxy)*cos(u*6.28318)*.02*w);}
else if(grain==2){float u=h*9.,v=smoothstep(1.2,.3,fwidth(u));N=normalize(N+ax*(n1(u)+n1(u*2.7)*.6-.8)*.07*v);rough=clamp(rough+(n1(u*.6)-.5)*.10*v,.08,1.);}
else if(grain==3){vec3 q=lp*.42;N=normalize(N+.035*sin(q.yzx*1.7+2.*sin(q.zxy*1.3)));}
else if(grain==4){vec3 q=lp*3.;float v=smoothstep(1.2,.3,length(fwidth(q)));N=normalize(N+.05*v*sin(q.yzx*2.3+2.*sin(q.zxy*1.9)));}}
#endif
float nv=clamp(dot(N,V),.02,1.),up=N.z*.5+.5;vec3 R=reflect(-V,N);R=normalize(mix(R,N,rough*rough*.6));
#ifdef LITE
float nl=max(dot(N,KEY),0.),vk=1.,vs=1.,ds=0.;vec3 Lk=KEY;
#else
vec3 Lk=kL;float nl=max(dot(N,Lk),0.),ds=max(dot(N,dL),0.),vk=nl>0.&&k.a<.5?keyVis(wp,G,max(dot(G,Lk),.02),gl_FragCoord.xy):1.,vs=k.a<.5?skyVis(wp,G,dot(G,dL),gl_FragCoord.xy):1.;
#endif
float alb=dot(base,vec3(.3,.6,.1)),occ=(1.-vs)*(1.-.35*alb)*ds/max(up,.15);
vec3 F0=mix(vec3(.04),base,metal),dif=base*(1.-metal);
float low=smoothstep(0.,1.,(wp.z-mirror.y)*room.w*8.);vec3 key=vec3(1.,.975,.94)*.77*nl*vk*clamp(1.+dot(wp-room.xyz,KEY)*room.w*.9,.6,1.35);
vec3 dome=vec3(.39,.41,.45)*up*(1.-occ)*mix(.80,1.05,low),bounce=(1.-up)*(lin(paper)*.24+.055);
vec3 filll=vec3(.175,.18,.19)*max(dot(N,normalize(V+vec3(0.,0.,.25))),0.)+vec3(.115,.13,.16)*max(dot(N,SIDE)*.75+.25,0.);
vec3 amb=dome+bounce+filll*(1.-occ*.6)*mix(.72,1.05,low);
vec3 spec=studio(R,rough)*brdf(F0,rough,nv);
float open=clamp(.35+.65*vk,0.,1.)*clamp(1.-occ*.7,0.,1.);spec*=mix(1.,open,.75);
// hot core of the key light, GGX with the lobe widened by the size of the lamp
{vec3 h=normalize(Lk+V);float a=clamp(rough*rough+.05,.02,1.),a2=a*a,nh=max(dot(N,h),0.),q=nh*nh*(a2-1.)+1.,D=a2/(3.14159*q*q),kk=a*.5,vz=.25/((nl*(1.-kk)+kk)*(nv*(1.-kk)+kk));vec3 F=F0+(1.-F0)*pow(1.-max(dot(V,h),0.),5.);spec+=F*min(D*vz,14.)*nl*vk*.42;}
spec*=mix(.8,1.,metal);vec3 c=dif*(key+amb)+spec;
if(coat>0.){vec3 rc=reflect(-V,G);float f=.04+.96*pow(1.-clamp(nv0,0.,1.),5.);c=c*(1.-f*coat)+studio(rc,.09)*f*coat*mix(1.,open,.7);}
c=mix(c,c*1.08+vec3(1.,.42,.02)*(.05+.6*pow(1.-nv,2.5)),glow);
if(inside)c=mix(c*.5,vec3(.42,.16,.01),.3);
c=tone(max(c,0.));
float mask=clamp(dot(dif*amb+spec*.6,vec3(.3,.6,.1))/max(dot(dif*(key+amb)+spec,vec3(.3,.6,.1)),1e-4),.25,1.);
// result colours: only a whisper of form shading, no light colour, no highlights
if(k.a>.01){vec3 u=base*(.74+.26*clamp(dot(N,normalize(V+vec3(0.,0.,.6))),0.,1.));c=mix(c,u,k.a);mask=mix(mask,.3,k.a);}
// silhouettes of rounded parts: a line about a pixel wide where the surface turns away
float rim=(1.-smoothstep(.5,1.7,abs(nv0)/max(edgeN,1e-5)*.5/sil))*step(1e-5,edgeN)*step(abs(nv0),.45);
c=mix(c,lin(color*.2),rim*.3*fill*(1.-k.a));
vec3 line=bg+(lin(paper*.5+.5)-bg)*(.045+.05*max(N.z,0.)+.06*pow(1.-nv,3.));line=mix(line,vec3(1.),rim*.4);
c=mix(line,c,fill);
#ifdef LITE
float a=fill*exp(-(wp.z-mirror.y)/grade);o=vec4(sqrt(clamp(c,0.,1.)*a),a);
#else
o=vec4(c,mask*fill);
#endif
}`

export const DEPTH_V = V + `layout(location=0) in vec3 P;layout(location=2) in vec3 D;uniform mat4 VP,M;uniform float bend;out vec3 wp;void main(){vec4 w=M*vec4(P+D*bend,1.);wp=w.xyz;gl_Position=VP*w;}`
export const DEPTH_F = H + `in vec3 wp;uniform vec4 clip;uniform float fill;out vec4 o;void main(){if(dot(wp,clip.xyz)>clip.w)discard;if(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))>=fill)discard;o=vec4(1.);}`

export const FLOOR_V = V + `uniform mat4 VP;uniform vec4 g;out vec3 w;void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;w=vec3(g.xy+p*g.w,g.z);gl_Position=VP*vec4(w,1.);}`
export const FLOOR_F = H + COMMON + SHADOW + `in vec3 w;uniform vec4 g;uniform sampler2D rf;uniform vec3 eye;uniform float under,cell,mirr;out vec4 o;
float grid(vec2 p,float s,float t){vec2 q=p/s,f=fwidth(q),d=abs(fract(q-.5)-.5)/max(f,1e-5);float l=1.-min(min(d.x,d.y)/t,1.);return l*clamp(1.2-max(f.x,f.y)*2.6,0.,1.);}
void main(){vec2 uv=gl_FragCoord.xy/vp;float r=length(w.xy-g.xy)/g.w,fade=(1.-smoothstep(.25,1.,r))*under;vec3 c=sheet(uv);
if(flatBg.a<.5)c=mix(c,vec3(1.),max(grid(w.xy,cell,1.)*.1,grid(w.xy,cell,1.)*.1+grid(w.xy,cell*5.,1.2)*.26)*fade);
vec3 N=vec3(0.,0.,1.),l=lin(c);float k=1.-keyVis(w,N,kL.z,gl_FragCoord.xy),s=1.-skyVis(w,N,dL.z,gl_FragCoord.xy);
float sh=clamp(k*.60+s*2.*dL.z*.52,0.,1.)*fade;
if(mirr>0.){vec4 m=(textureLod(rf,uv,1.5)+textureLod(rf,uv,2.6)*2.+textureLod(rf,uv,3.6))/4.;float f=mirr*(.08+.5*pow(1.-max(normalize(eye-w).z,0.),4.))*fade;l=l*(1.-m.a*f)+m.rgb*m.rgb*f;}
l=mix(l,flatBg.a>.5?vec3(.03,.034,.045):lin(deep*vec3(.35,.45,.62)),sh);o=vec4(l,fade);}`

export const LINE_V = V + `layout(location=0) in vec3 A;layout(location=1) in vec3 B;layout(location=2) in vec3 NA;layout(location=3) in vec3 NB;uniform mat4 VP,M;uniform vec2 vp;uniform float px;out vec3 wp,n;
void main(){vec4 a=VP*M*vec4(A,1.),b=VP*M*vec4(B,1.);vec2 c=vec2(gl_VertexID&1,(gl_VertexID>>1)&1),d=(b.xy/b.w-a.xy/a.w)*vp;d=length(d)<1e-4?vec2(1.,0.):normalize(d);vec4 p=c.x<.5?a:b;wp=(M*vec4(c.x<.5?A:B,1.)).xyz;n=mat3(M)*(c.x<.5?NA:NB);p.xy+=(vec2(-d.y,d.x)*(c.y*2.-1.)+d*(c.x*2.-1.)*.5)*px/vp*p.w;p.z-=.0006*p.w;gl_Position=p;}`
// Drawn edges. On solid parts they behave like a tiny rounded edge: dark in general, bright where they catch a lamp.
export const LINE_F = H + COMMON + STUDIO + `uniform vec4 ink,clip;uniform vec3 color,eye;uniform float catchl;in vec3 wp,n;out vec4 o;
void main(){if(dot(wp,clip.xyz)>clip.w)discard;vec4 c=vec4(ink.rgb,ink.a);if(catchl>0.&&dot(n,n)>.01){vec3 N=normalize(n),V=normalize(eye-wp),s=studio(reflect(-V,N),.38);float h=smoothstep(.55,1.7,max(s.r,s.g))*catchl;vec3 b=lin(color);c=mix(c,vec4(tone(b*1.05+s*mix(.025,.12,smoothstep(.0,.25,max(b.r,b.g)))),.62),h);}o=vec4(c.rgb*c.a,c.a);}`

// Cut faces: engineering hatch, the same spacing on screen at any zoom, a different angle for each part.
export const CAP_V = V + `uniform mat4 VP;uniform vec3 o0,ex,ey;out vec3 wp;void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;wp=o0+ex*p.x+ey*p.y;gl_Position=VP*vec4(wp,1.);}`
export const CAP_F = H + COMMON + `uniform vec4 hatch;uniform vec3 face,ink;uniform float fill,glow,dp;out vec4 o;
void main(){vec2 q=gl_FragCoord.xy-hatch.xy;float u=dot(q,vec2(-sin(hatch.z),cos(hatch.z)))/(hatch.w*dp),d=abs(fract(u)-.5)*hatch.w*dp,l=smoothstep(1.25*dp,.35*dp,d);vec3 c=mix(lin(face),lin(ink),l*.85);c=mix(c,vec3(1.),glow*.25);o=vec4(mix(lin(sheet(gl_FragCoord.xy/vp)),c,fill),0.);}`

export const BG_F = H + COMMON + 'in vec2 uv;out vec4 o;void main(){o=vec4(lin(sheet(uv)),0.);}'

// Ambient occlusion at half size; depth goes along so the blur can stop at edges.
export const AO_F = H + `in vec2 uv;uniform sampler2D z;uniform vec4 pj,fr;uniform vec2 vp;uniform float turn,zf;out vec4 o;
float dz(vec2 u){return pj.y/(texelFetch(z,ivec2(clamp(u,vec2(0.),vec2(.9999))*vp),0).r*2.-1.+pj.x);}
vec3 W(vec2 u){float d=dz(u);u=(floor(clamp(u,vec2(0.),vec2(.9999))*vp)+.5)/vp;vec2 n=u*2.-1.;return vec3((n.x-fr.z)*fr.x*d,(n.y-fr.w)*fr.y*d,-d);}
void main(){float raw=texelFetch(z,ivec2(uv*vp),0).r;if(raw>=.99999){o=vec4(1.);return;}vec2 e=2./vp;vec3 p=W(uv),r=W(uv+vec2(e.x,0.))-p,l=p-W(uv-vec2(e.x,0.)),u=W(uv+vec2(0.,e.y))-p,b=p-W(uv-vec2(0.,e.y));
vec3 N=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(u.z)<abs(b.z)?u:b));float R=pj.w,ph=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584)))+turn)*6.283,s=0.;vec2 rad=min(vec2(R/(fr.x*-p.z),R/(fr.y*-p.z))*.5,vec2(.12));
for(int i=0;i<16;i++){float t=(float(i)+.5)/16.,a=ph+float(i)*2.3999;vec3 v=W(uv+vec2(cos(a),sin(a))*t*rad)-p;float d=length(v)+1e-4;s+=max(dot(N,v)/d-.12,0.)*(1.-smoothstep(R*.5,R*1.6,d));}
float q=clamp(-p.z/zf,0.,.9999)*255.;o=vec4(clamp(1.-s/16.*2.1,0.,1.),floor(q)/255.,fract(q),1.);}`

// Scene colour times occlusion. out: 0 linear, 1 ready for the screen
export const COMPOSE_F = H + `in vec2 uv;uniform sampler2D im,ao,z;uniform vec2 sc,vp,aov,pj;uniform vec3 tint;uniform float use,zf,soft,show;out vec4 o;
vec3 enc(vec3 c){c=clamp(c,0.,1.);return mix(c*12.92,1.055*pow(max(c,1e-6),vec3(1./2.4))-.055,step(.0031308,c));}
void main(){vec4 s=textureLod(im,min(uv,1.-.5/vp)*sc,0.);vec3 c=s.rgb;if(use>0.&&s.a>.004){float d=pj.y/(texelFetch(z,ivec2(min(uv,vec2(.9999))*vp),0).r*2.-1.+pj.x),a=0.,w=0.;ivec2 m=ivec2(uv*aov),lim=ivec2(aov)-1;
for(int x=-1;x<2;x++)for(int y=-1;y<2;y++){vec3 t=texelFetch(ao,clamp(m+ivec2(x,y),ivec2(0),lim),0).rgb;float q=exp(-abs((t.g*255.+t.b)/255.*zf-d)/soft)+1e-4;a+=t.r*q;w+=q;}
a=a/w;a=mix(1.,a*sqrt(a),use*s.a);c*=mix(tint,vec3(1.),a);}
if(show>.5){float g=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;c=enc(c)+g/255.;}o=vec4(c,1.);}`
export const SHOW_F = H + `in vec2 uv;uniform sampler2D im;out vec4 o;vec3 enc(vec3 c){c=clamp(c,0.,1.);return mix(c*12.92,1.055*pow(max(c,1e-6),vec3(1./2.4))-.055,step(.0031308,c));}
void main(){float g=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;o=vec4(enc(texelFetch(im,ivec2(gl_FragCoord.xy),0).rgb)+g/255.,1.);}`
// Saved pictures, flipped for reading back. With two exposures (on black and on white) the difference gives true transparency.
export const SAVE_F = H + `uniform sampler2D im,im2;uniform float matte,high;out vec4 o;vec3 enc(vec3 c){c=clamp(c,0.,1.);return mix(c*12.92,1.055*pow(max(c,1e-6),vec3(1./2.4))-.055,step(.0031308,c));}
void main(){ivec2 p=ivec2(gl_FragCoord.x,high-gl_FragCoord.y);vec3 c=texelFetch(im,p,0).rgb;float a=1.;if(matte>.5){vec3 w=texelFetch(im2,p,0).rgb-c;a=clamp(1.-(w.r+w.g+w.b)/3.,0.,1.);c=a>.004?c/a:vec3(0.);}float g=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;o=vec4(enc(c)+g/255.,a);}`

// Liquid glass over the finished picture
export const GLASS_F = H + `in vec2 uv;uniform sampler2D im;uniform vec2 res;uniform float d;uniform int n;uniform vec4 rect[10];uniform vec4 look[10];out vec4 o;
float sd(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return min(max(q.x,q.y),0.)+length(max(q,0.))-r;}
vec3 blur(vec2 u,float l){vec2 e=exp2(l)/res*.75;return (textureLod(im,u,l).rgb*2.+textureLod(im,u+e*vec2(1.,.4),l).rgb+textureLod(im,u+e*vec2(-.4,1.),l).rgb+textureLod(im,u-e*vec2(1.,.4),l).rgb+textureLod(im,u-e*vec2(-.4,1.),l).rgb)/6.;}
void main(){vec2 f=gl_FragCoord.xy;vec3 c=texelFetch(im,ivec2(f),0).rgb;
for(int i=0;i<n;i++){vec4 r=rect[i],k=look[i];vec2 ce=r.xy+r.zw*.5,p=f-ce,h=r.zw*.5;float g=sd(p,h,k.x);
if(g>0.){float s=sd(p+vec2(0.,10.*d),h,k.x);c*=1.-.3*k.w*exp(-max(s,0.)/(15.*d));continue;}
float w=min(20.*d,min(h.x,h.y)*.7),e=clamp(1.+g/w,0.,1.);vec2 G=normalize(vec2(sd(p+vec2(1.,0.),h,k.x)-sd(p-vec2(1.,0.),h,k.x),sd(p+vec2(0.,1.),h,k.x)-sd(p-vec2(0.,1.),h,k.x))+1e-5);
float bendy=e*e*e*58.*d;vec2 u=(f-G*bendy)/res;float lod=mix(k.z,.6,e*e);vec3 b=vec3(blur(u-G*e*e*1.6*d/res,lod).r,blur(u,lod).g,blur(u+G*e*e*1.6*d/res,lod).b);
b=mix(b,vec3(dot(b,vec3(.3,.5,.2))),-.25);b=mix(b,vec3(.03,.1,.42),k.y);b+=.045+.05*(1.-uv.y);
float lt=dot(G,normalize(vec2(-.5,.86))),ed=smoothstep(-1.6*d,-.4*d,g);b+=ed*(.16+.62*pow(max(lt,0.),2.5)+.3*pow(max(-lt,0.),4.))+e*e*.07*max(lt,0.);
c=mix(c,b,smoothstep(.5,-.5,g)*k.w);}
o=vec4(c,1.);}`
