// Original one-ink ex libris for the ShirOS workbench. Run with node scripts/folio-print.mjs.
// The plate has transparent paper so CSS can tint it with any chosen ink.
import {writeFileSync} from 'node:fs';
let seed = 415;
const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const {PI, sin, cos, sqrt, abs} = Math;
const fmt = n => +n.toFixed(1);
const xy = (x,y) => fmt(x) + ' ' + fmt(y);
let svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 278" stroke="#000" stroke-width="1.2" fill="none">\n';
const draw = s => svg += s + '\n';
const path = (d,attr='') => draw('<path d="'+d+'" '+attr+'/>');
const line = (d,w=1) => path(d,'stroke-width="'+w+'"');
const solid = d => path(d,'stroke="none" fill="black"');
const group = a => draw('<g '+a+'>');
const end = () => draw('</g>');
const star = (x,y,r) => {
  group('transform="translate('+xy(x,y)+') scale('+(r/10).toFixed(2)+')"');
  solid('M0 -13Q1 -1 10 0Q1 1 0 13Q-1 1 -10 0Q-1 -1 0 -13Z');
  end();
};
const dot = (x,y,r=1) => draw('<circle cx="'+fmt(x)+'" cy="'+fmt(y)+'" r="'+fmt(r)+'" fill="black" stroke="none"/>');
const ellipse = (x,y,a,b,attr='') => draw('<ellipse cx="'+x+'" cy="'+y+'" rx="'+a+'" ry="'+b+'" '+attr+'/>');
const point = (a,r) => xy(500 + r*cos(a),107 + r*sin(a));
// Fine sunburst and the stellar meridian.
for(let i=0;i<176;i++){
  const a = i*PI/88, r=72+6*rnd(), z=105+35*rnd()+(i%4?0:26);
  if ((sin(a)<0 && 105+z*sin(a)<4) || (sin(a)>0 && 107+z*sin(a)>211) || abs(sin(a+.32))<.32) continue;
  line('M'+point(a,r)+'L'+point(a,z), i%4?.72:1.35);
}
line('M500 0v35M491 15h18M346 107a154 154 0 0 1 25 -84M654 107a154 154 0 0 0 -25 -84',.8);
star(500,15,10);
for(let i=0;i<124;i++){
  const x=62+rnd()*874, y=14+rnd()*164;
  if (y<abs(x-500)*.31-30 || Math.hypot(x-500,y-107)<164) continue;
  if(i%6===0)star(x,y,2+rnd()*3);else dot(x,y,.56+rnd()*.95);
}
for(const [x,y,r] of [[160,109,11],[298,40,7],[320,105,13],[686,68,10],[843,115,6],[746,116,4],[585,30,4],[418,26,4],[224,79,4]])star(x,y,r);
line('M169 105l55 -26 29 20 18 -41 27 -18M686 68l23 24 37 24 21 -40 46 8',.65);
for(const [x,y] of [[253,99],[271,58],[709,92],[767,76],[813,84]])dot(x,y,2.1);
// Elliptic rings meet the limb at two different longitudes.
group('transform="translate(500 107) rotate(-18)"');
draw('<defs><clipPath id="disk"><circle r="62.2"/></clipPath><clipPath id="gaps"><path d="M-190 -90H190V-1H-190ZM-190 35H190V90H-190Z"/></clipPath></defs>');
group('clip-path="url(#gaps)"');
ellipse(0,0,64,64,'stroke-width="2.3"');
group('clip-path="url(#disk)"');
for(let i=0;i<54;i++){
  const y=-75+i*2.69;
  const weight = fmt(.59+(i/54)*1.55+((i>24&&i<28)||(i>14&&i<17)||i>41?.78:0));
  line('M-76 '+y.toFixed(1)+'q75 '+fmt(18+8*cos(y*.04))+' 152 0',weight);
}
for(let i=0;i<19;i++){
  const x=i*2.65;
  line('M9 -66Q'+xy(103-x,-20)+' '+xy(39-x*.4,58),1);
}
end();end();
for(const [a,b,w] of [[94,17,.9],[99,18,1.7],[106,19,2.9],[119,22,1.4],[125,23,3.7],[134,25,1.2],[141,27,2.7],[148,29,.85],[158,32,.9]]){
  const x=66, y=-b*sqrt(1-(x/a)**2);
  line('M'+xy(-x,y)+'A'+xy(a,b)+' 0 1 0 '+xy(x,y),w);
}
end();
// Thin wisps around the foothills, drawn like lines from a burin.
for(const [x,y,l] of [[56,149,93],[220,135,156],[270,164,116],[612,162,113],[722,133,199],[809,156,136],[372,175,80],[548,181,78]]){
  group('transform="translate('+xy(x,y)+') scale('+(l/140).toFixed(2)+' 1)"');
  solid('M0 0L29 -2Q33 -9 54 -6Q74 -21 92 -6L113 -5L91 -4Q73 -16 55 -4Q37 -6 29 0ZM5 3L46 1Q64 -8 86 0L140 3ZM27 7L93 5L123 7Z');
  end();
}
// Two banks, horizontal cuts on water.
for(let i=0;i<82;i++){
  const x=289+rnd()*402, y=221+rnd()*57;
  if(abs(x-500)< 20+rnd()*22)continue;
  const w=6+rnd()*56;
  solid('M'+xy(x,y)+'l'+xy(w*.68,-.9)+' '+xy(w*.32,.9)+'Z');
}
for(let i=0;i<13;i++){
  const w=22-i+rnd()*14;
  line('M'+xy(500-w,218+i*4.75)+'h'+fmt(2*w),.95);
}
function cypress(x,y,h,k=1) {
  const w=h*.08*k;
  let d='M'+xy(x,y-h);
  for(const side of [1,-1]){
    for(let j=0;j<=28;j++){
      const t=side===1?j/28:1-j/28;
      d+='L'+xy(x+side*w*(.08+sin(t*PI*.86)**.92)*(.6+rnd()*.54),y-h+t*h*.89);
    }
    if(side===1)d+='L'+xy(x+1,y)+'h-2';
  }
  solid(d+'Z');
  line('M'+xy(x,y)+'v-'+fmt(h*.67),1.6);
}
function peak(x,y,w,h) {
  group('transform="translate('+xy(x,y)+') scale('+(w/120).toFixed(2)+' '+(h/50).toFixed(2)+')"');
  line('M0 50L22 35L24 35L35 23L40 24L60 0L69 10L71 10L91 32L94 31L120 50Z',1.2);
  solid('M60 0L55 15L58 12L47 31L61 18L53 38L65 28L66 19L71 25L69 17L87 32L78 28L110 49L115 47L93 31L90 32L71 10L68 10Z');
  for(let j=1;j<25;j++){
    const k=j*4;
    const z=Math.abs(60-k)*.74+7+rnd()*5;
    if(z<49)line('M'+xy(k,z)+'L'+xy(k-10,50),1.3);
  }
  end();
}
for(const [x,y,w,h] of [[268,172,156,48],[354,185,112,35],[427,202,75,18],[494,196,105,24],[553,187,122,33],[616,168,107,52]])peak(x,y,w,h);
line('M224 220H772',1.65);
// The nearer banks are cut through a dark mass, leaving ivory hatching.
function temple(x,y,scale){
  group('transform="translate('+xy(x,y)+') scale('+scale+')"');
  solid('M-3 0V-4H0V-8H4V-12H103V-8H108V-4H112V0ZM1 -62V-65L52 -88L108 -66V-61ZM4 -59H105V-52H4Z');
  line('M-2 -67L52 -92L111 -67M0 -51H110',2);
  for(let i=0;i<6;i++){
    const u=9+16*i;
    solid('M'+u+' -49h11v3h-2l1 31h2v2h-12v-2h2l1 -31h-3Z');
    line('M'+(u+1)+' -42v24',.95);
  }
  end();
}
function bank(right) {
  group(right?'transform="translate(1000 0) scale(-1 1)"':'');
  const off=right?14:0;
  if(right){
    temple(193,205,.86);
    cypress(172,204,121);cypress(151,211,91,.76);cypress(298,218,64);
  }else{
    temple(264,210,.47);
    cypress(216,196,140);cypress(235,198,110,.87);cypress(185,203,92);cypress(152,206,60,.86);
  }
  const pts=[[0,278],[13,269],[31,268],[50,258],[74,260],[118,224],[154,207+off],[181,190+off],[226,189+off],[238,197+off],[262,210+off],[304,210+off],[319,219+off],[350,226+off],[363,229+off],[379,236+off],[405,240+off],[351,245+off],[424,254+off],[442,259+off],[381,262+off],[461,275],[462,278]];
  let d='M0 278';
  for(let i=1;i<pts.length;i++){
    const [a,b]=pts[i-1], [x,y]=pts[i];
    const n=Math.ceil(abs(x-a)/4);
    for(let j=1;j<=n;j++)d+='L'+xy(a+(x-a)*j/n,Math.min(278,b+(y-b)*j/n+rnd()*4-2));
  }
  const id=right?'east':'west';
  draw('<defs><mask id="'+id+'"><path fill="white" stroke="none" d="'+d+'Z"/>');
  for(let j=0;j<115;j++){
    const x=rnd()*380, y=214+rnd()*64;
    const w=3+rnd()*36;
    solid('M'+xy(x,y)+'l'+xy(w,-(rnd()*6))+' '+xy(-w+5,2+rnd()*3)+'Z');
  }
  for(let i=0;i<27;i++) line('M'+xy(122+i*6,189)+'l-67 94',1.1);
  draw('</mask></defs>');
  draw('<rect x="0" y="165" width="495" height="113" fill="black" stroke="none" mask="url(#'+id+')"/>');
  for(let j=0;j<16;j++){
    const x=45+rnd()*105;
    cypress(x,275-(x-45)*.55,14+rnd()*36);
  }
  cypress(96,249,right?81:65); cypress(81,260,right?52:89,.7);
  for(let i=0;i<6;i++)cypress(318+i*6,226+off+i*1.6,10+26*rnd(),1.4);
  end();
}
bank(false); bank(true);
line('M0 277H1000',2);
draw('</svg>');
writeFileSync(new URL('../src/shiros/apps/web/folio-orbit.svg',import.meta.url),svg);
