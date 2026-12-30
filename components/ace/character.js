// The whole character: its drawing, poses and movement. Swap this file to change him.
// Delivered as mainpot-mock/v20/ace.js; the app added `export` and `stop`, and keeps thinking still off screen.
export const ACE=(()=>{// one flat figure drawn from joints. A pose is a few short lists of numbers; blending poses blends the numbers
const N=n=>+n.toFixed(1),mix=(a,b,t)=>a+(b-a)*t,H=Math.hypot;
// closed shape: corners v, corner radius r, outward bulge b per side
const poly=(v,r,b)=>{const n=v.length,E=v.map((p,i)=>{const q=v[(i+1)%n],l=H(q[0]-p[0],q[1]-p[1])||1,k=b?b[i]*2/l:0,c=[(p[0]+q[0])/2+(q[1]-p[1])*k,(p[1]+q[1])/2-(q[0]-p[0])*k],u=Math.min(r[i]/l,.5),w=1-Math.min(r[(i+1)%n]/l,.5),z=(s,t)=>[0,1].map(d=>mix(mix(p[d],c[d],s),mix(c[d],q[d],s),t));return[z(u,u),z(u,w),z(w,w),q]});
const f=p=>N(p[0])+' '+N(p[1]);return'M'+f(E[0][0])+E.map((e,i)=>`Q${f(e[1])} ${f(e[2])}Q${f(e[3])} ${f(E[(i+1)%n][0])}`).join('')+'Z'};
// a limb with a joint: cut like the card, wide and flat ended
const limb=(p,q,s,w,r)=>{const u=(a,b)=>{const l=H(b[0]-a[0],b[1]-a[1])||1;return[(a[1]-b[1])/l,(b[0]-a[0])/l]},n0=u(p,q),n2=u(q,s),l=H(n0[0]+n2[0],n0[1]+n2[1])||1,n1=[(n0[0]+n2[0])/l,(n0[1]+n2[1])/l],o=(a,m,d)=>[a[0]+m[0]*d,a[1]+m[1]*d];
return poly([o(p,n0,w[0]),o(q,n1,w[1]),o(s,n2,w[2]),o(s,n2,-w[2]),o(q,n1,-w[1]),o(p,n0,-w[0])],[w[0],r,w[2],w[2],r,w[0]])};
const EYE=(rx,ry,j,c=0)=>{const i=rx*.55,k=ry*.55,y=ry*(c*.72-1),m=mix(k,-y,c),I=mix(i,rx*.8,c),o=[-rx,0,-rx,-m,-I,y,0,y,I,y,rx,-m,rx,0,rx,k,i,ry,0,ry,-i,ry,-rx,k,-rx,0],a=[-4.2,1.6,-3.4,-4.2,3.4,-4.2,4.2,1.6,4.4,3.8,2.2,4.1,1.6,2.5,.9,.4,-.9,.4,-1.6,2.5,-2.2,4.1,-4.4,3.8,-4.2,1.6].map(z=>z*FC.joy);return o.map((z,q)=>N(mix(z,a[q],j))).join(' ').replace(/^(\S+ \S+) /,'M$1C')+'Z'};
const MOUTH=([w,a,b,u,l,x])=>{const h=1.3,E=(s,y)=>{const p=.45*w,q=y-(u+l)/2,k=H(p,q);return[s*p/k*h,q/k*h]},e=E(1,b),f=E(-1,a),P=(m,n)=>N(m)+' '+N(n),X=x+w,Y=x-w;return`M${P(Y-f[1],a+f[0])}C${P(x-w*.55,u)} ${P(x+w*.55,u)} ${P(X+e[1],b-e[0])}C${P(X+e[1]+e[0]*1.3,b-e[0]+e[1]*1.3)} ${P(X-e[1]+e[0]*1.3,b+e[0]+e[1]*1.3)} ${P(X-e[1],b+e[0])}C${P(x+w*.62,l)} ${P(x-w*.62,l)} ${P(Y+f[1],a-f[0])}C${P(Y+f[1]+f[0]*1.3,a-f[0]+f[1]*1.3)} ${P(Y-f[1]+f[0]*1.3,a+f[0]+f[1]*1.3)} ${P(Y-f[1],a+f[0])}Z`};
const TONGUE=([w,a,b,u,l,x,t])=>{const y=(a+b)/8+l*.75-.7,k=w*.56*t;return`M${N(x-k)} ${N(y-2.4*t)}Q${N(x)} ${N(y-6*t)} ${N(x+k)} ${N(y-2.4*t)}Q${N(x)} ${N(y+2*t)} ${N(x-k)} ${N(y-2.4*t)}Z`};
const SPADE='M0-18.3C1-14.1 10.5-10.7 10.5-4C10.5-.5 8 1.7 5.1 1.7C3.3 1.7 2.1 1 1.3 0H-1.3C-2.1 1-3.3 1.7-5.1 1.7C-8 1.7-10.5-.5-10.5-4C-10.5-10.7-1-14.1 0-18.3Z';
// the foot of the spade runs into the upper lip, wherever the lip is
const STEM=([w,a,b,u,l,x])=>{const e=((a+b)/2-1.35)*.25+u*.75+.7,t=FC.stem,o=-1.5,v=Math.min(t*2.6,w*.7);return`M${-t} ${o}C${-t} ${N(e*.5)} ${N(-t+x*.5)} ${N(e-1)} ${N(x-v)} ${N(e)}H${N(x+v)}C${N(t+x*.5)} ${N(e-1)} ${t} ${N(e*.5)} ${t} ${o}Z`};
const AP='M-15 13V7H-12L-4-13H5L13 7H16V13H1V7H4L3 4H-6L-7 7H-4V13ZM-4-1H1L-1.500-8Z';
// figure: pose -> [[d, plum?, transform]]
const figure=p=>{const[a,b,c,d,e,f,g,h]=p.t,bi=(u,v)=>[mix(mix(a,c,u),mix(g,e,u),v),mix(mix(b,d,u),mix(h,f,u),v)],D=57.3,
tilt=(Math.atan2(d-b,c-a)*2+Math.atan2(f-h,e-g))/3*D,
leg=([x,y,bx,by,lift,s],u)=>{const q=bi(u,.93),r=-lift*s/D,w=FC.leg,V=(m,n,j=r)=>[x+Math.cos(j)*m-Math.sin(j)*n,y+Math.sin(j)*m+Math.cos(j)*n],c=V(0,-40,r*.8),dl=H(c[0]-q[0],c[1]-q[1])||1,nx=(c[1]-q[1])/dl*w[1],ny=(q[0]-c[0])/dl*w[1],k=[mix(q[0],c[0],.5)+bx,mix(q[1],c[1],.5)+by],R=w[2]+36*Math.max(s,0),Z=w[2]-36*Math.min(s,0);
return[poly([[q[0]-w[0],q[1]],[q[0]+w[0],q[1]],[k[0]+nx,k[1]+ny],V(w[2],-38,r*.8),V(R-2,-35),V(R,0),V(-Z,0),V(2-Z,-35),V(-w[2],-38,r*.8),[k[0]-nx,k[1]-ny]],[2,2,24,14,18,11,11,18,14,24])]},
arm=([ex,ey,hx,hy],side)=>{const v=.43,l=mix(b,h,v),s=side<0?[mix(a,g,v)+30,l]:[mix(c,e,v)-30,mix(d,f,v)],z=[s[0]+hx,s[1]+hy],t=p.h[0],T=v=>v.map(([x,y])=>[z[0]+x*t,z[1]+y*t]);return[limb(s,[s[0]+ex,s[1]+ey],z,FC.arm,34),...(side>0?[poly(T([[-42,-26],[42,-26],[42,40],[-42,40]]),[26,26,26,26],[3,3,3,3]),poly(T([[-40,0],[-50,-52],[-12,-62],[2,-16]]),[8,18,18,8])]:[])]};
const F=bi(p.f[0],p.f[1]),ft=`translate(${N(F[0])} ${N(F[1])}) rotate(${N(tilt+p.f[2])}) scale(${FC.k})`,E=p.e,[gx,gy]=p.g,q=bi(0,0),ta=Math.atan2(d-b,c-a),tb=Math.atan2(h-b,g-a);
const K=(()=>{const[z,o]=p.k,l=H(a-c,b-d),v=H(e-c,f-d),A=[c+(a-c)*z/l,d+(b-d)*z/l+3],B=[c+(e-c)*z/v-3,d+(f-d)*z/v],M=[(A[0]+B[0])/2,(A[1]+B[1])/2],T=[M[0]+(c-M[0])*o+(o>0?p.k[2]||0:0),M[1]+(d-M[1])*o-(o>0?p.k[3]||0:0)];return[A,B,poly([[A[0]-2,A[1]],T,[B[0],B[1]+2]],[2,26,2],o>0?[-7,9,0]:[3,3,0])]})();
const P=[[poly([[a,b],K[0],K[1],[e,f],[g,h]],[24,6,6,18,18],[p.b[0]*.8,0,p.b[1]*.8,p.b[2],p.b[3]]),0],[K[2],2],...leg(p.L,.27).map(z=>[z,0]),...leg(p.R,.71).map(z=>[z,0]),...[...arm(p.A,-1),...arm(p.B,1)].map(z=>[z,0]),
[AP,1,`translate(${N(q[0]+Math.cos(ta)*30+Math.cos(tb)*30)} ${N(q[1]+Math.sin(ta)*30+Math.sin(tb)*30)}) rotate(${N(ta*D)}) scale(1.14)`]];
P.push([SPADE,1,ft+` scale(${FC.s})`],[STEM(p.m),1,ft]);
P.push([MOUTH(p.m),1,ft],[TONGUE(p.m),0,ft],[EYE(E[0],E[1],E[4],E[8]),1,ft+` translate(${N(-FC.ex+gx)} ${N(FC.ey+gy)}) rotate(${N(E[6])})`],[EYE(E[2],E[3],E[5],E[9]),1,ft+` translate(${N(FC.ex+gx)} ${N(FC.ey+gy)}) rotate(${N(E[7])})`]);

return P};
// every pose, one per place
const FC={k:5.6,joy:1.05,leg:[33,29,27],arm:[25,21,24],s:.39,stem:.9,ex:8,ey:-9.6};
const e=(rx,ry,lx=rx,ly=ry,rl=0,rr=0,jl=0,jr=0,cl=0,cr=0)=>[lx,ly,rx,ry,jl,jr,rl,rr,cl,cr],SM=[8.4,1.6,.6,5.2,10,0,0];
const base={h:[0],k:[50,-.65],t:[84,18,276,8,298,284,102,296],b:[7,-10,0,10],f:[.5,.6,0],g:[0,0],e:e(3.9,5.4),m:SM,L:[140,378,0,0,0,-1],R:[242,378,0,0,0,1],A:[-56,50,-60,110],B:[56,50,62,110]};
const P={neutral:base,
hero:{k:[58,.9,2,8],t:[138,22,334,58,288,300,88,284],b:[14,-14,0,14],f:[.48,.6,0],g:[-1.4,0],m:[9,1.2,.4,5.2,10.8,0,0],L:[130,378,0,0,0,-1],R:[250,378,4,0,0,1],A:[-80,-10,-102,-98],B:[46,56,58,112]},
wait:{k:[48,-.55],t:[84,30,276,14,302,280,108,290],b:[8,-9,0,12],f:[.49,.61,0],g:[-2,-.6],e:e(3.9,5.3),m:[5.6,4.4,3,4.2,7,0,0],L:[150,378,0,0,0,-1],R:[262,376,4,0,12,1],A:[-54,52,-76,108],B:[94,36,6,92]},
think:{k:[0,0],t:[104,18,300,34,296,290,96,288],b:[8,-12,0,14],f:[.49,.62,0],g:[-1.8,-1.7],e:e(3.9,5,3.9,5.7),m:[5.4,3.4,5,4,6.8,.3,0],L:[148,378,0,0,0,-1],R:[244,378,0,0,0,1],A:[-60,46,-80,102],B:[96,-26,-34,-146]},
won:{k:[58,.9,4,12],t:[86,-10,296,-20,282,262,90,276],b:[8,-14,0,-12],f:[.5,.58,0],e:e(4,5.4,4,5.4,0,0,1,1),m:[9.2,1,.6,3,16.4,0,1],L:[136,378,0,0,0,-1],R:[346,300,-4,16,72,1],A:[-68,-46,-88,-128],B:[72,-48,100,-124]},
lost:{k:[52,-.95],t:[128,80,322,132,300,308,86,306],b:[9,-22,0,26],f:[.5,.62,-10],g:[-.6,1.5],e:e(3.9,4.9,3.9,4.9,-17,17,0,0,.34,.34),m:[6.2,6.4,5.4,3.6,6,0,0],L:[126,378,2,0,0,-1],R:[242,378,-2,0,0,1],A:[-62,40,-86,102],B:[58,46,66,102]},
even:{k:[50,-.65],t:[78,42,282,24,298,290,96,296],b:[8,3,0,4],f:[.5,.6,3],g:[0,-.4],e:e(3.9,5),m:[7.2,4.6,1.4,4,6.8,0,0],L:[134,378,0,0,0,-1],R:[252,378,0,0,0,1],A:[-52,50,-114,-10],B:[52,48,114,-22]},
bad:{k:[0,0],t:[94,46,286,40,300,290,88,296],b:[5,8,0,8],f:[.5,.62,0],g:[0,.4],e:e(4,5.7,4,5.7,20,-20),m:[6.6,5.2,5.4,2.2,5,0,0],L:[138,378,0,0,0,-1],R:[246,378,0,0,0,1],A:[-104,-8,30,-142],B:[104,-8,-30,-144]},
good:{k:[58,.9,2,8],t:[84,14,290,10,290,284,100,292],b:[9,2,0,8],f:[.5,.6,0],e:e(3.9,5.4,3.9,5.4,0,0,1,1),m:[8.6,1.4,.6,5.2,10.4,0,0],L:[136,378,0,0,0,-1],R:[250,378,0,0,0,1],h:[1],A:[-60,46,-78,104],B:[78,50,96,-2]}};
for(const k in P){P[k]={...base,...P[k]};P[k].m=P[k].m.map((v,i)=>i>0&&i<5?v-.7:v);P[k].f=[P[k].f[0],P[k].f[1]+.02,P[k].f[2]]}
P.glad={...P.good,h:[0],A:base.A,B:base.B,e:P.won.e};
// idle beats: after a long, uneven quiet gap one short act of the pose itself, never the same one twice running. [ms, changed joints, ms to hold, lift]
const I={neutral:[[[260,{g:[-1.6,0]},900]],[[420,{t:[78,20,270,10,298,284,102,296]},900]]],
hero:[[[170,{A:[-82,-14,-132,-84]}],[170,{A:[-78,-8,-86,-104]}],[170,{A:[-82,-14,-132,-84]}],[170,{A:[-78,-8,-86,-104]}]],[[220,{g:[-2.4,1]},1100]],[[480,{t:[126,26,322,54,288,300,88,284],g:[-2.4,.6]},800]]],
wait:[[1,2,3].flatMap(()=>[[90,{R:[262,378,4,0,0,1]},60],[140,{},100]]),[[260,{g:[1.8,-.4]},1300]],[[170,{A:[-54,48,-92,98]}],[220,{A:[-52,54,-60,112]}],[170,{A:[-54,48,-92,98]}]]],
won:[[[130,{A:[-70,-40,-92,-104],B:[74,-42,104,-100]},40],[150,{A:[-66,-52,-82,-140],B:[70,-54,94,-138]},260,7]],[[260,{R:[334,322,-2,16,60,1]}],[200,{R:[350,292,-4,16,78,1]},120]]],
lost:[[[620,{t:[128,72,320,122,300,307,86,305]},120],[520,{t:[127,87,324,140,302,309,84,307],f:[.5,.61,-5]},500]],[[300,{g:[.8,-.8],e:e(3.9,5,3.9,5,-8,8,0,0,.2,.2)},1100]]],
even:[[[190,{A:[-50,42,-118,-32],B:[50,40,118,-44],t:[76,46,280,32,294,290,92,296]},320]],[[280,{g:[1.8,0]},1000]]],
bad:[[[170,{f:[.465,.62,-3]}],[210,{f:[.535,.62,3]}],[190,{f:[.48,.62,-2]}]],[[260,{g:[-1.4,1]},800]]],
good:[[[150,{B:[76,42,100,-20]},70],[150,{}],[150,{B:[76,42,100,-20]},120]],[[240,{g:[1.4,0]},900]]]};
const TN=c=>c===2?'#ad80c4':`var(--a${c?'f':'b'})`,CR=[1.07,.88],TL=[.95,1.06],RM=matchMedia('(prefers-reduced-motion: reduce)').matches,IO=t=>t<.5?2*t*t:1-(2-2*t)**2/2,OUT=t=>1-(1-t)**2,IN=t=>t*t;
return(el,pose)=>{el.setAttribute('viewBox','60 0 330 378');let cur=P[pose],rest=pose,m=[0,0,0,1,1],job=0,seen=true,last=-1,timer,watch;
const stop=()=>{job++;clearTimeout(timer);watch?.disconnect()};
el.innerHTML='<g>'+figure(cur).map(([d,c])=>`<path fill="${TN(c)}"${d===AP?' fill-rule="evenodd"':''}/>`).join('')+'</g>';const g=el.firstChild,ps=[...g.children];
const draw=()=>{figure(cur).forEach(([d,c,t],i)=>{ps[i].setAttribute('d',d);if(t)ps[i].setAttribute('transform',t)});g.setAttribute('transform',`translate(${N(m[0]+195)} ${N(m[1]+378)}) rotate(${N(m[2])}) scale(${m[3].toFixed(3)} ${m[4].toFixed(3)}) translate(-195 -378)`)};draw();
// blend to a pose (name, or joints changed from the present one); o: x, y, r, s=[width,height], e=easing
const to=(q,ms,o={})=>new Promise(done=>{const me=job,a=cur,b=typeof q==='string'?P[q]:{...cur,...q},f=m,k=o.s||[1,1],z=[o.x??m[0],o.y??0,o.r??0,...k],e=o.e||IO;let s=0;const st=n=>{if(me!==job||!el.isConnected)return;s=s||n;const u=Math.min(1,(n-s)/ms),v=e(u);cur={};for(const j in b)cur[j]=b[j].map((w,i)=>mix(a[j][i]||0,w,v));m=f.map((w,i)=>mix(w,z[i],v));draw();u<1?requestAnimationFrame(st):done()};requestAnimationFrame(st)}),
wait=ms=>new Promise(d=>{const me=job;timer=setTimeout(()=>me===job&&el.isConnected&&d(),ms)}),set=q=>{job++;cur=P[rest=q];m=[0,0,0,1,1];draw()},
wink=async()=>{const k=cur.e;if(k[4]+k[5]>1)return;await to({e:k.map((v,i)=>i===1||i===3?.7:i>7?0:v)},70);await to({e:k},120)},
idle=async()=>{const l=I[rest]||I.neutral;for(;;){await wait(1500+Math.random()*2500);if(document.hidden||!seen)continue;await wink();if(Math.random()<.4){const[z,o,...l]=P[rest].k;await to({k:[z,o<0?o+.4:o-.5,...l]},90);await to(rest,150)}await wait(1800+Math.random()*(Math.random()<.3?8000:3500));if(document.hidden||!seen)continue;last=(last+1+Math.floor(Math.random()*(l.length-1)))%l.length;for(const[ms,q,h,y]of l[last]){await to({...P[rest],...q},ms,{y:-(y||0)});if(h)await wait(h)}await to(rest,300)}},
hop=async(q,h,up=230)=>{await to(q,up,{y:-h,e:OUT});await to(q,up*.85,{e:IN})},
go=async(q,ms=280)=>{job++;rest=q;await to(q,ms,{x:0});idle()},
win=async()=>{job++;rest='won';await to({},190,{s:CR});await to('won',90,{s:TL});await hop('won',74,250);await to('won',80,{s:CR});await hop('won',34,170);await to('won',70,{s:CR});await to('won',160);idle()},
lose=async()=>{job++;rest='lost';await wait(420);await wink();await wait(160);await to({...P.lost,t:[127,90,324,144,302,309,84,307]},620);await to('lost',300);idle()},
even=async()=>{job++;rest='even';await wait(300);await to({g:[-1.6,0]},180);await wait(260);await to({g:[1.6,0]},220);await wait(260);await to({...P.even,A:[-50,42,-118,-36],B:[50,40,118,-48]},240);await wait(220);await to('even',260);idle()},
walk=async(d,n)=>{job++;m=[d,0,0,1,1];const S=[{L:[104,360,6,-8,14,-1],R:[262,378,8,0,0,-1]},{L:[166,378,6,0,0,-1],R:[196,356,-10,-10,10,-1]}],w={...P[rest],A:P.neutral.A,B:P.neutral.B};for(let i=0;i<n;i++)await to({...w,...S[i%2],[i%2?'A':'B']:i%2?[-62,44,-88,92]:[62,44,88,92]},160,{x:d*(1-(i+1)/n),y:-3,r:i%2?1.5:-1.5,e:t=>t});await to({...w,L:P[rest].L,R:P[rest].R},120,{x:0,s:CR});await to(rest,220);for(const[ms,q]of I[rest][0])await to(q,ms);await to(rest,240);idle()},
think=async()=>{job++;await to('think',200);for(;;){if(document.hidden||!seen){await wait(500);continue}for(const x of[-12,-36,-12,-34])await to({B:[92,-26,x,-148]},80);await wait(60);await to({g:[1.8,-1.7]},130);await wait(170);await to('think',130)}},
done=async()=>{job++;rest='glad';await to({},80,{s:CR});await hop('glad',26,120);await to('glad',60);idle()},
jump=async()=>{const back=rest;job++;await to({},130,{x:0,s:CR});await hop('won',60,220);await to('won',80,{s:CR});await to('won',120);await wait(500);rest=back;await to(back,240);idle()};
if(RM)return{stop,set,go:set,win:()=>set('won'),lose:()=>set('lost'),even:()=>set('even'),walk(){},think:()=>set('think'),done:()=>set('glad'),jump(){},idle(){}};
watch=new IntersectionObserver(l=>seen=l.at(-1).isIntersecting);watch.observe(el);return{stop,set,go,win,lose,even,walk,think,done,jump,idle:()=>{job++;idle()}}}})();
