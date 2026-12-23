// What the stage stands on, one fragment shader a look (looks.ts). Each paints a drink's four colours (palette.ts) and its
// own way from the last drink (uA) to the new one (uB) while uP runs 0..1. liquid.ts drives them.
import { NOISE } from './gl'
import type { LookId } from './looks'

const HEAD = `precision highp float;
uniform vec2 uR;uniform float uT,uP,uSeed,uFizz,uMix,uW,uDir,uSnow;uniform vec3 uA[4],uB[4],uRip;
uniform vec3 uCup;uniform vec2 uLay; // the cup: x, y, radius; the floor under it, the name's lower edge (over 8: the ticket's screen). All in widths, from the bottom left
${NOISE}
float ring(vec2 p){float rd=length(p-uRip.xy),rt=uRip.z;return rt<1.2?sin((rd-rt*.5)*60.)*exp(-90.*(rd-rt*.5)*(rd-rt*.5))*(1.-rt/1.2):0.;}
`

/** Құрақ: a patchwork medallion sewn around the cup, the same on every side. A new drink turns the patches over, from the
 *  cup outwards. */
const KURAK = `${HEAD}
vec3 pick(vec3 k[4],float i){i=mod(i,4.);return i<.5?k[0]:i<1.5?k[1]:i<2.5?k[2]:k[3];}
vec3 patchAt(vec3 k[4],vec2 a,vec2 f,float seed,float far){
  float r=a.x+a.y,kind=mod(floor(h21(vec2(r,seed))*5.)+mod(a.x,2.),4.);
  float i=mod(r+floor(seed),3.),j=i+1.;
  float side=kind<1.?step(1.,f.x+f.y):kind<2.?step(f.x,f.y):kind<3.?step(abs(f.x-.5)+abs(f.y-.5),.5):step(.5,f.x)*step(.5,f.y)+step(f.x,.5)*step(f.y,.5);
  vec3 c=mix(pick(k,i+1.),pick(k,j+1.),side);
  if(kind>=2.&&kind<3.&&abs(f.x-.5)+abs(f.y-.5)<.24)c=pick(k,i+1.);
  return mix(c,mix(k[0],k[0]*mix(.93,1.05,side),.9),far); // out of the medallion only the seams are left
}
void main(){
  vec2 p=gl_FragCoord.xy/uR.x;float S=uCup.z*.36;
  vec2 g=(p-uCup.xy)/S,ic=floor(g),f=fract(g);
  vec2 a=vec2(ic.x<0.?-ic.x-1.:ic.x,ic.y<0.?-ic.y-1.:ic.y);
  if(ic.x<0.)f.x=1.-f.x; if(ic.y<0.)f.y=1.-f.y;
  float r=a.x+a.y,wait=min(r*.055,.55),t=clamp((uP-wait)/.4,0.,1.);
  float w=max(abs(cos(t*3.14159)),.02);
  vec2 q=vec2((f.x-.5)/w+.5,f.y);
  float top=uCup.y+S*(ic.y+1.)>uLay.y?1.:0.; // the name lies on plain cloth
  // the ticket's screen: plain cloth under the cup, and beside it when the screen is wide, for the words and the rider
  float shot=step(8.,uLay.y),aside=step(1.,uR.x/uR.y)*step(2.5,a.x);
  float far=max(max(top,shot*max(step(ic.y,-3.5),aside)),smoothstep(5.5,6.5,r));
  vec3 c=t<.5?patchAt(uA,a,q,uSeed,far):patchAt(uB,a,q,mod(uSeed*7.13+1.7,50.),far);
  vec2 ed=min(q,1.-q);float seam=min(ed.x,ed.y);
  c*=1.-.16*exp(-seam*26.)*(1.-far*.4);
  c*=1.+.05*(f.y-f.x)*(1.-far)+.035*(vn(gl_FragCoord.xy*vec2(.9,.22))-.5)+.035*(vn(gl_FragCoord.xy*vec2(.22,.9))-.5); // the weave
  if(seam<0.)c=(t<.5?uA[0]:uB[0])*.55;
  c*=mix(1.,.82+.18*w,step(.001,t)*step(t,.999));
  c+=ring(p)*.05;
  gl_FragColor=vec4(c,1.);
}`

/** Слои: the screen is a glass. Foam, the drink and what lies at the bottom drift into one another like milk into coffee.
 *  A new drink is poured in from below with a splash; milk and syrup (uMix) swirl into the one that is there. */
const SLOI = `${HEAD}
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
vec3 body(vec3 k[4],vec2 p,float asp,vec2 n){
  float r=uCup.z,shot=step(8.,uLay.y);
  vec3 h=mix(vec3(uLay.y-.035,uCup.y+r*.1,uCup.y-r*.85),vec3(uCup.y+r*1.25,uCup.y+r*.55,uCup.y-r*.9),shot);
  float s=.012*sin(p.x*7.+uT*.7)+.007*sin(p.x*15.-uT*1.1);
  vec3 d=p.y-h+vec3(s+(n.x-.5)*.03,s+(n.x-.5)*.5,-s+(n.y-.5)*.36);
  vec3 c=mix(k[3]*mix(.82,1.,smoothstep(0.,h.z,p.y)),k[2],smoothstep(-.05,.07,d.z));
  c=mix(c,k[1],smoothstep(-.035,.05,d.y));
  c*=1.+.22*(n.y-.5);
  c*=1.-.2*exp(-max(-d.x,0.)*22.); // the foam's shadow
  float foam=smoothstep(-.004,.004,d.x);
  vec3 top=k[0]*(.965+.05*vn(p*130.)+.03*vn(p*310.))-.05*exp(-max(d.x,0.)*40.);
  c=mix(c,top,foam);
  c+=.1*exp(-d.x*d.x*9000.);
  vec2 g=p-uCup.xy;c=mix(c,min(c*1.1+.05,1.),exp(-3.*dot(g,g)/(r*r))*(1.-foam));
  float e=abs(p.x-.5)*2.;
  c*=1.-.3*pow(e,9.);
  c+=.12*exp(-pow((p.x-.045)/.011,2.))*smoothstep(0.,.3,p.y)+.06*exp(-pow((p.x-.965)/.006,2.)); // the glass itself
  return c;
}
void main(){
  vec2 p=gl_FragCoord.xy/uR.x;float asp=uR.y/uR.x,e=uP;
  vec2 q=p*vec2(2.3,1.7);float f=fbm(q+vec2(uT*.03,-uT*.025));
  vec2 n=vec2(fbm(q*1.5+2.2*f+uT*.03),fbm(q*1.2-2.*f+vec2(7.,3.)-uT*.02));
  vec3 b=body(uB,p,asp,n),c=b;
  if(e<1.&&uMix>.5)c=mix(body(uA,p,asp,n),b,smoothstep(0.,.35,e*1.4-n.x*.55-.12*length(p-uCup.xy)));
  else if(e<1.){
    float h=mix(-.2,asp+.22,e),am=.05+.05*sin(e*3.14159);
    h+=am*sin(p.x*5.+uT*3.1+uSeed)+am*.5*sin(p.x*11.-uT*4.3+uSeed*2.)+.1*sin(e*3.14159)*exp(-14.*(p.x-.5)*(p.x-.5));
    float d=h-p.y;
    for(int i=0;i<9;i++){
      float k=float(i),r1=h21(vec2(k,uSeed)),r2=h21(vec2(k+9.,uSeed)),r3=h21(vec2(k+21.,uSeed)),t=clamp((e-.12-.4*r1)*2.1,0.,1.);
      vec2 o=vec2(.5+(r2-.5)*(.35+t*.9),mix(-.2,asp+.22,.12+.4*r1)+t*(.75+.5*r3)-t*t*.55);
      d=-smin(-d,length(p-o)-(.018+.04*r3)*sin(3.14159*clamp(t*1.08,0.,1.)),.05);
    }
    float px=1.6/uR.x,m=smoothstep(-px,px,d);
    b+=(1.-smoothstep(0.,.028,d))*.18*(1.-e)*m;
    c=mix(body(uA,p,asp,n)*(1.-.18*(1.-smoothstep(0.,.09,-d))),b,m);
  }
  c+=ring(p)*.06;
  if(uFizz>.01)for(int i=0;i<16;i++){
    float k=float(i),v=.05+.07*h21(vec2(k,8.)),y=fract(uT*v+h21(vec2(k,3.)))*asp*1.1,x=h21(vec2(k,5.))+.015*sin(uT*1.4+k*2.);
    float r=.005+.013*h21(vec2(k,11.)),l=length(p-vec2(x,y));
    c+=uFizz*(.15*smoothstep(r,r*.72,l)*smoothstep(r*.45,r,l)+.14*smoothstep(r*.3,0.,length(p-vec2(x-r*.35,y+r*.35))));
  }
  c+=(h21(gl_FragCoord.xy)-.5)*.014;
  gl_FragColor=vec4(c,1.);
}`

/** Витрина: a wall of hand-glazed tiles under a lamp, and the stone counter the cup stands on. For a new drink the glaze
 *  changes tile by tile, a glint running down from the lamp. */
const VITRINA = `${HEAD}
void main(){
  vec2 p=gl_FragCoord.xy/uR.x;float asp=uR.y/uR.x,shot=step(8.,uLay.y),r=uCup.z;
  float S=(uW<640.?38.:54.)/uW,fl=uLay.x;
  vec2 lamp=mix(vec2(uCup.x,asp+.04),uCup.xy,shot);
  vec2 g=vec2(p.x,p.y-max(fl,0.))/S;
  g+=(vec2(vn(p*46.),vn(p*46.+9.))-.5)*.07;
  vec2 ic=floor(g),f=fract(g),e2=min(f,1.-f);
  float r1=h21(ic+3.),r2=h21(ic+17.),t=clamp((uP*1.5-length((ic+.5)*S+vec2(0.,max(fl,0.))-lamp)*.6/max(asp,1.)-.15*r1)/.3,0.,1.);
  vec3 k0=mix(uA[0],uB[0],t),k1=mix(uA[1],uB[1],t),k2=mix(uA[2],uB[2],uP),k3=mix(uA[3],uB[3],t);
  vec3 c=mix(k0,k1,smoothstep(.35,1.,r1)*.8)*(.86+.26*r2);
  float low=(1.-shot)*step(.0,fl);
  if(low>.5&&ic.y<2.)c=k3*(1.+.5*r2);
  else if(low>.5&&ic.y<3.)c=mod(ic.x,2.)<1.?k2*.86:k3*(1.+.4*r2); // a border over the dark rows
  vec2 b=(f-.5);b=sign(b)*smoothstep(.34,.5,abs(b))*1.1;
  vec2 tilt=(vec2(h21(ic+1.),h21(ic+2.))-.5)*.62+(vec2(vn(p*70.+ic),vn(p*70.+ic+5.))-.5)*.42;
  vec3 N=normalize(vec3(tilt+b,1.5)),L=normalize(vec3(lamp-p,.42)),H=normalize(L+vec3(0.,0.,1.));
  float dy=max(lamp.y-p.y,0.),pool=mix(smoothstep(1.25,.0,abs(p.x-lamp.x)/(.3+dy*.6))*smoothstep(1.9,.1,dy/max(asp,1.)),smoothstep(1.3,.1,length(p-lamp)),shot);
  float quiet=max(shot,step(fl,-.5)); // the menu and the ticket have words on the wall
  c*=(.42+.8*pool)*(1.-.24*quiet)*(1.-.45*shot*smoothstep(uCup.y-r*.7,uCup.y-r*1.5,p.y));
  c+=(pow(max(dot(N,H),0.),70.)*(.4*pool+.05)*(1.-.65*quiet)+.05*pow(max(N.y,0.),2.))*vec3(1.,.94,.82);
  c+=sin(t*3.14159)*.3*vec3(1.,.95,.85);
  c=mix(mix(k3,k0,.25)*(.35+.5*pool),c,smoothstep(.012,.06,min(e2.x,e2.y)));
  vec2 sh=(p-uCup.xy-vec2(.0,-r*.25))/vec2(r*1.05,r*1.15);
  c*=1.-.42*(1.-shot)*step(0.,fl)*exp(-1.8*dot(sh,sh));
  if(p.y<fl){
    float y=fl-p.y,v=fbm(p*vec2(3.,7.)+2.*fbm(p*4.)); // travertine
    vec3 s=k2*(.93+.1*v)-.05*smoothstep(.52,.6,v)*smoothstep(.7,.6,v);
    s=mix(s,k0,.16*exp(-y*16.));s+=.1*exp(-y*220.);
    float pit=smoothstep(.74,.8,vn(p*vec2(60.,150.)))*smoothstep(.5,.62,vn(p*9.+4.));s*=1.-.13*pit;
    c=s*(.8+.24*smoothstep(1.1,.0,abs(p.x-lamp.x)));
    vec2 q=vec2((p.x-uCup.x)/(r*.95),y/(r*.22)-.25);c*=1.-.35*exp(-2.2*dot(q,q));
  }
  c+=ring(p)*.05+(h21(gl_FragCoord.xy)-.5)*.012;
  gl_FragColor=vec4(c,1.);
}`

/** Тамғалы: slabs of painted rock in a low sun. For a new drink the sun swings over and the slabs take the new colour one
 *  after another. */
const TAMGALY = `${HEAD}
vec2 o2(vec2 i){return vec2(h21(i+3.1),h21(i+41.7));}
void main(){
  vec2 p=gl_FragCoord.xy/uR.x;float asp=uR.y/uR.x;
  vec2 x=p*(uW<640.?2.4:3.1)*vec2(1.,.82)+.22*(vec2(fbm(p*3.),fbm(p*3.+5.))-.5)+2.3,ic=floor(x),f=fract(x),mg=vec2(0.),mr=vec2(0.);
  float md=8.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=vec2(float(i),float(j)),r=g+o2(ic+g)-f;float d=dot(r,r);if(d<md){md=d;mr=r;mg=g;}}
  float ed=8.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){vec2 g=mg+vec2(float(i),float(j)),r=g+o2(ic+g)-f;if(dot(mr-r,mr-r)>1e-4)ed=min(ed,dot(.5*(mr+r),normalize(r-mr)));}
  vec2 id=ic+mg;
  float wait=min(length((p+mr/3.)-uCup.xy)*.4,.5)+.1*h21(id),t=clamp((uP-wait)/.35,0.,1.);
  vec3 k0=mix(uA[0],uB[0],t),k1=mix(uA[1],uB[1],t),k2=mix(uA[2],uB[2],t),k3=mix(uA[3],uB[3],t);
  float an=2.15+1.5*sin(uP*3.14159);
  vec3 L=normalize(vec3(cos(an),sin(an),.95));
  float w=.0035,b0=fbm(p*8.)+.4*fbm(p*27.),bx=fbm((p+vec2(w,0.))*8.)+.4*fbm((p+vec2(w,0.))*27.),by=fbm((p+vec2(0.,w))*8.)+.4*fbm((p+vec2(0.,w))*27.);
  vec3 N=normalize(vec3((o2(id+9.)-.5)*1.25-vec2(bx-b0,by-b0)/w*.075,1.));
  float li=clamp(dot(N,L),0.,1.);
  vec3 c=mix(k1,k0,smoothstep(.3,.85,li));
  c*=.86+.3*li;
  float st=fbm(vec2(p.x*1.1+h21(id)*4.,p.y*11.+1.5*b0));
  c=mix(c,c*.78+k3*.14,smoothstep(.5,.62,st)*.42);
  c=mix(c,k2,.16*smoothstep(.86,1.,li));
  c*=1.+.1*(vn(gl_FragCoord.xy*.45)-.5);
  c=mix(k3*.55,c,smoothstep(.0,.035,ed));
  c+=k2*.14*smoothstep(.075,.035,ed)*smoothstep(.0,.03,ed)*li;
  c=mix(c,k3*(.7+.5*li),.68*step(8.,uLay.y)*smoothstep(uCup.y-uCup.z*.7,uCup.y-uCup.z*1.5,p.y)); // the ticket's words lie on the dark varnish
  c+=ring(p)*.05;
  gl_FragColor=vec4(c,1.);
}`

/** Свет: the shop's wall of fluted dark wood under a terracotta ceiling, the ring of light around the cup, the pale counter.
 *  For a new drink the light goes out and runs round the ring again in the drink's colour. */
const SVET = `${HEAD}
void main(){
  vec2 p=gl_FragCoord.xy/uR.x;float asp=uR.y/uR.x,shot=step(8.,uLay.y),r=uCup.z,fl=uLay.x,menu=(1.-shot)*step(fl,-.5),ph=step(uW,640.);
  float n=mix(46.,25.,ph),sx=fract(p.x*n),id=floor(p.x*n),h1=h21(vec2(id,1.));
  float gr=fbm(vec2(p.x*95.+id*3.,p.y*2.4+h1*9.)),rib=smoothstep(0.,.2,sx)*smoothstep(1.,.8,sx);
  vec3 c=mix(uA[0],uB[0],uP)*(.55+.8*gr)*(.85+.28*h1)*(.42+.58*rib);
  c+=c*.35*exp(-pow((sx-.3)/.12,2.));
  vec2 q=p-uCup.xy;float d=length(q*vec2(1.,mix(1.,.9,smoothstep(r,r*1.8,length(q))))),R=mix(r*.82,r*.8,shot),s=d-R;
  float a=abs(atan(q.x,q.y))/3.14159,on=1.,off=0.;
  if(uP<1.){on=smoothstep(a*.5,a*.5+.07,(uP-.3)*1.2)*(uP<.74?.3+.7*step(.42,h21(vec2(floor(uP*44.),uSeed))):1.);off=1.-smoothstep(.02,.2,uP);}
  on*=1.-menu;off*=1.-menu;
  vec3 L=uA[1]*off+uB[1]*on,K=uA[2]*off+uB[2]*on;
  float wide=exp(-abs(s)/(r*mix(.24,.36,step(0.,s)))),near=exp(-abs(s)/(r*.07));
  c+=L*(wide*.62*(.35+.65*rib)*(.45+.95*gr)+near*.5)+K*near*.32;
  c+=L*.05*exp(-d*1.6);
  float ch=asp-mix(.075,.13,ph);
  for(int i=0;i<2;i++){ // two downlights
    vec2 o=vec2(i==0?.24:.76,ch);float y=max(o.y-p.y,0.),w=(p.x-o.x)/(.06+y*.34);
    c+=c*1.5*exp(-w*w)*exp(-y*2.6)*step(p.y,ch);
  }
  if(p.y>ch){
    float v=(p.y-ch)/(asp-ch);
    c=vec3(.60,.215,.085)*(.62+.5*v)+L*.10*(1.-v)*exp(-6.*(p.x-uCup.x)*(p.x-uCup.x));
    for(int i=0;i<2;i++){vec2 o=(p-vec2(i==0?.24:.76,ch+(asp-ch)*.42))*vec2(1.,1.9);float l=length(o);c+=vec3(1.,.93,.82)*smoothstep(.017,.011,l)+vec3(1.,.6,.3)*.34*exp(-l*26.);}
  }
  c*=mix(1.,.55,smoothstep(.006,.0,abs(p.y-ch)));
  if(p.y<fl){
    float y=fl-p.y;
    c=vec3(.925,.885,.85)*(.93+.05*vn(p*9.)+.05*vn(p*260.))*(.86+.16*smoothstep(1.,.0,abs(p.x-.5)));
    c=mix(c,c*(.55+.75*L),.55*exp(-y*7.)*exp(-pow((p.x-uCup.x)/(r*1.3),2.)));
    c+=.09*exp(-y*240.);
    vec2 g=vec2((p.x-uCup.x)/(r*.8),y/(r*.17)-.2);c*=1.-.5*exp(-2.4*dot(g,g));
  }
  float m=max(c.r,max(c.g,c.b));if(m>.96)c=mix(c*.96/m,vec3(1.,.95,.85),min(.55,(m-.96)*.45)); // too much light turns pale, not green
  c+=ring(p)*.05+(h21(gl_FragCoord.xy)-.5)*.014;
  gl_FragColor=vec4(c,1.);
}`

/** Стакан: the side of the shop's paper cup, its rolled white rim on top. For a new drink the cup turns and brings the
 *  next colour round, the way the drink itself comes (uDir). */
const STAKAN = `${HEAD}
void main(){
  vec2 p=gl_FragCoord.xy/uR.x;float asp=uR.y/uR.x,u=(p.x-.5)*2.,ph=step(uW,640.);
  float x=uDir>0.?p.x:1.-p.x,xb=1.12-1.3*uP,t=uP>=1.?1.:smoothstep(xb-.0015,xb+.0015,x);
  vec3 k=mix(uA[0],uB[0],t),dk=mix(uA[1],uB[1],t);
  float turn=uP<1.?.12*sin(uP*3.14159)*uDir:0.;
  float sh=sqrt(max(0.,1.-pow((u+.2+turn)*.8,2.)));
  vec3 c=mix(dk*.86,k,smoothstep(.1,.92,sh));
  c+=.075*exp(-pow((u+.5+turn)/.2,2.))+.025*exp(-pow((u-.72+turn)/.1,2.));
  c*=(.975+.05*vn(p*vec2(300.,340.)))*(.93+.1*p.y/asp);
  if(uP<1.)c*=1.-.45*exp(-abs(x-xb)*60.)*step(x,xb);
  float w=mix(.045,.075,ph),yr=asp-w*.55-w*.95*(1.-u*u*.95),v=(p.y-yr)/w;
  c*=1.-.42*exp(-max(-v,0.)*2.2);
  if(v>0.){float g=clamp(v,0.,1.);c=vec3(1.,.985,.965)*mix(.66,1.,smoothstep(0.,.55,g))*(1.-.09*smoothstep(.75,1.,g))*(.9+.1*sh);if(v>1.)c=vec3(.93,.90,.86)*(.88+.12*sh);}
  c+=ring(p)*.06;
  gl_FragColor=vec4(c,1.);
}`

/** Вечер: the shopfront after dark. The signboard with the drink's name, the windows with the shop's light in them, snow.
 *  For a new drink the lamps go out and come on again, a window after a window. */
const VECHER = `${HEAD}
float lit(float i,float tt){return tt>=1.?1.:smoothstep(.0,.05,tt-.32-.13*i)*(tt<.52+.13*i?.25+.75*step(.4,h21(vec2(floor(tt*40.),i+uSeed))):1.);}
void main(){
  vec2 p=gl_FragCoord.xy/uR.x;float asp=uR.y/uR.x,shot=step(8.,uLay.y),r=uCup.z,fl=max(uLay.x,0.),ph=step(uW,640.),bd=uLay.y-mix(.066,.088,ph);
  float i=p.x<.19?0.:p.x>.81?2.:1.,on=lit(i,uP),off=uP<1.?1.-smoothstep(.02,.1,uP-.06*i):0.;
  vec3 k0=mix(uA[0],uB[0],smoothstep(0.,.25,uP*1.25-p.x)),k3=mix(uA[3],uB[3],uP),k1=uA[1]*off+uB[1]*on,k2=uA[2]*off+uB[2]*on,c;
  if(shot>.5){
    c=k3*(1.35-.5*p.y/asp)+uB[0]*.35*exp(-2.2*length(p-uCup.xy));
    for(int j=0;j<14;j++){float f=float(j),h=h21(vec2(f,3.)),g=h21(vec2(f,8.));vec2 o=vec2(h,g*asp*.55+.02);float l=length(p-o),R=.03+.05*h21(vec2(f,5.));
      c+=mix(uB[1],uB[2],h)*.13*smoothstep(R,R*.86,l)*(.7+.3*smoothstep(R*.5,R,l));}
  }else if(p.y>bd){
    float y=p.y-bd;
    c=k0*(.92+.22*smoothstep(.0,.5,y)+.06*vn(p*vec2(3.,220.)));
    c+=vec3(.42,.36,.55)*.16*exp(-pow((y-.17)/.13,2.))*smoothstep(.62,.1,abs(p.x-.5));
    c*=mix(.5,1.,smoothstep(0.,.007,y));c+=k1*.10*exp(-y*22.);
  }else if(p.y>bd-.024){
    float y=bd-p.y;c=mix(vec3(.30,.19,.14),vec3(.86,.66,.46),(.25+.75*max(on,off)))*(.6+.4*smoothstep(0.,.02,y))*(.72+.28*smoothstep(.02,.1,abs(fract(p.x*mix(34.,20.,ph))-.5)));
  }else if(p.y>fl){
    float H=bd-.024-fl,yy=(p.y-fl)/H,ax=abs(p.x-.5),ce=.70+ax*.30;
    vec3 wall=k2*mix(.60,.88,smoothstep(.0,.7,yy))*(1.-.25*ax);
    vec3 back=mix(k1*.34,k1*.62,smoothstep(.2,.75,yy)); // the wooden wall behind the bar
    c=mix(back,wall,smoothstep(.25,.30,ax));
    vec2 g=vec2(p.x*24.,yy*H*24.),ig=floor(g),fg=fract(g)-.5;
    if(ax<.27&&yy>.30&&yy<.68){float h=h21(ig),l=length(fg);vec3 b=h<.3?vec3(.85,.2,.15):h<.55?vec3(.95,.72,.25):h<.75?vec3(.5,.62,.2):vec3(1.,.9,.7);c+=b*k2*.38*step(.34,h21(ig+5.))*smoothstep(.5,.36,l);}
    c+=k2*.42*(exp(-pow((yy-.46)/.010,2.))+exp(-pow((yy-.61)/.010,2.)))*smoothstep(.27,.24,ax);
    c=mix(c,k2*mix(.62,.8,yy*4.),smoothstep(.26,.24,yy)*smoothstep(.34,.32,ax)); // the bar
    c=mix(c,mix(k1,vec3(.70,.27,.13)*max(on,off),.45)*(.62+.5*(yy-ce)/(1.-ce)),smoothstep(-.012,.012,yy-ce)); // the ceiling
    for(int j=0;j<5;j++){float f=float(j)-2.;vec2 o=(p-vec2(.5+f*.185,fl+H*(.80+.045*abs(f))))*vec2(1.,1.25);float l=length(o);c+=(k2*.95*smoothstep(.016,.010,l)+k2*.28*exp(-l*22.))*max(on,off);}
    c+=k1*.16*exp(-3.*length(p-vec2(.5,fl+H*.6)));
    c+=.035*smoothstep(.04,.0,abs(fract(p.x*.9+p.y*.55+.1)-.5)-.09); // the glass
    float fr=min(min(abs(ax-.31),abs(ax-.5)),min(abs(yy-.985)*H,yy*H));
    float w=mix(.009,.014,ph);vec3 fc=vec3(.085,.05,.065)*(1.+1.2*smoothstep(w*.3,w,fr));
    c=mix(fc,c,smoothstep(w,w+.002,fr));
  }else{
    float y=fl-p.y,m=fbm(p*vec2(7.,16.)),near=exp(-y*mix(3.2,2.4,ph));
    vec2 b=vec2(p.x*(9.+y*3.),y*26.);b.x+=.5*mod(floor(b.y),2.);vec2 fb=abs(fract(b)-.5);
    vec3 stone=vec3(.26,.24,.28)*(.8+.5*h21(floor(b)));stone*=1.-.5*smoothstep(.40,.48,max(fb.x,fb.y));
    float sn=mix(0.,smoothstep(.36,.5,m+.28*exp(-y*14.)),uSnow);
    c=mix(stone,vec3(.80,.82,.90)*(.86+.2*m),sn);
    float sp=smoothstep(.62+y*.5,.1,abs(p.x-.5));
    c=mix(c*vec3(.50,.47,.62),c*(k1*.45+k2*.75),sp*near*.85*max(on,off));
    c+=.12*uSnow*exp(-y*150.);
    vec2 g=vec2((p.x-uCup.x)/(r*.85),y/(r*.17)-.2);c*=1.-.5*exp(-2.4*dot(g,g));
  }
  if(uSnow>.5)for(int j=0;j<4;j++){
    float f=float(j),sc=5.+f*4.5;vec2 q=p*sc+vec2(sin(uT*.35+f*2.)*.35+f*3.7,uT*(.55+.16*f));vec2 ic=floor(q);
    float h=h21(ic+f*17.),g=h21(ic+f*31.);
    if(h>.45){vec2 o=vec2(.2+.6*g+.12*sin(uT*.8+h*30.),.2+.6*h21(ic+f*7.));float R=.035+.055*h21(ic+2.);c+=vec3(.95,.95,1.)*(.62-.1*f)*smoothstep(R,R*.35,length(fract(q)-o));}
  }
  c+=ring(p)*.05+(h21(gl_FragCoord.xy)-.5)*.012;
  gl_FragColor=vec4(c,1.);
}`

/** «Стекло» has none: its studio is a picture (Studio.tsx). */
export const GROUNDS: Partial<Record<LookId, string>> = { kurak: KURAK, sloi: SLOI, vitrina: VITRINA, tamgaly: TAMGALY, svet: SVET, stakan: STAKAN, vecher: VECHER }
