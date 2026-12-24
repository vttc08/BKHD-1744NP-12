import * as T from 'three';
import { PI,rand,metals,group,box,cyl,ring,extrude,rect,hole,fastener,batch,wire,label,mesh,draw,
  black,ink,plastic,silver,edge,gold,print,dark } from './parts.js';

const lacquer=metals(0x20232a,.27,.46), insulator=metals(0x272930,.12,.51),
  mask=metals(0x094a96,.22,.4),trace=metals(0x2065a8,.29,.48),
  brass=metals(0xe3b86b,.64,.3),contact=metals(0xffbc53,.63,.28),
  yellow=metals(0xfbb91d,.19,.32),stripe=metals(0xe42b43,.07,.45),
  ribbon=metals(0xc3c7cc,.09,.66),silverInk=metals(0xd9d9c9,.18,.61);
const signs=[-1,1];
const V=(...a)=>new T.Vector3(...a);

// All dimensions use mm. With USB at the far edge, pin 1 faces the lever.
// In the chip frame pin 1 is at upper left. Keep both frames explicit.
export function pad(n){
  return [n<=4?3.81:-3.81,0,2.54*(2.5-(n<=4?n:9-n))];
}
export function leg(n){
  return [n<=4?-3.68:3.68,0,1.27*((n<=4?n:9-n)-2.5)];
}
function text(g,txt,x,y,z,w,h,a=0,col='#e6e7de'){
  const l=label(g,txt,x,y,z,w,h,col);l.rotation.z=a;
}
function pcb(g,m,x,y,z,w,d,h,r=1){
  return extrude(g,m,rect(0,0,w,d,r),h,x,y,z,.055).rotateX(-PI/2);
}
function solder(g,x,y,z,r){
  cyl(g,silver,x,y+.06,z,r,.24,r+.09,20);
  cyl(g,edge,x,y+.26,z,r*.54,.23,r,18);
}
function capacitor(g,x,z,material=black,sz=1){
  box(g,silver,x,.34*sz,z,1.9*sz,.6*sz,1.02*sz,.09);
  box(g,material,x,.42*sz,z,1.22*sz,.67*sz,1.04*sz,.075);
}
function dip(g,x,z,l,w,pairs,pitch){
  box(g,insulator,x,1.11,z,l,1.85,w,.28);
  cyl(g,black,x+l*.41,2.05,z-w*.32,.47,.04);
  for(let i=0;i<pairs;i++)for(const d of signs){
    const px=x+(i-(pairs-1)/2)*pitch;
    box(g,silver,px,.15,z+d*(w*.5+.99),.56,.21,1.29,.075);
    box(g,edge,px,.68,z+d*(w*.5+.55),.47,1.02,.38,.09);
    box(g,silver,px,1.11,z+d*w*.5,.46,.3,1.28,.09);
  }
}
function programmer(root){
  const body=group(root),g=group(body);
  pcb(g,brass,0,-.82,-10,25.65,62.3,1.5,3.85);
  pcb(g,lacquer,0,-.055,-10,24.04,60.71,.2,3.24);
  for(const side of signs)for(let i=-18;i<9;i++)
    cyl(g,black,side*12.36,-.01,i*2,.098,.11,.098,8);
  // Folded USB shell with open end, two retention holes and separate contact block.
  const usb=group(g,0,2.68,-49.2);
  const roof=rect(0,0,12.12,18,.32);
  for(const s of signs)hole(roof,s*3.01,2.5,1.95,2.52,.11);
  extrude(usb,brass,roof,.22,0,2.16,0,.038).rotation.x=-PI/2;
  for(const s of signs)box(usb,brass,s*5.99,0,0,.19,4.33,17.98,.08);
  box(usb,brass,0,-2.08,0,12.06,.26,17.95,.09);
  box(usb,plastic,0,-.97,.28,11.8,1.92,17.42,.14);
  for(let i=0;i<4;i++){
    box(usb,gold,(i-1.5)*2.35,.06,-2.17,1.17,.13,11.3);
    box(g,silver,(i-1.5)*2.38,.49,-39.38,1.09,1.17,3.04,.24);
  }
  box(g,edge,0,1.19,-40.72,12.85,2.34,.94,.12);
  dip(g,1.01,-21.19,17.36,7.09,14,1.24);
  text(g,'CH341A',1,2.06,-21.63,8.98,1.84,PI,'#a3a6a5');
  text(g,'WCH',1,2.07,-19.18,4.48,1.21,PI,'#939791');
  pcb(g,dark,-9.66,.73,-20.78,4.36,10.65,1.48,2.04);
  pcb(g,silver,-9.66,1.58,-20.78,3.97,10.29,.97,1.95);
  text(g,'12.000',-9.66,2.1,-20.68,6.25,1.42,PI/2,'#585759');
  box(g,silver,2,.27,-31.5,7.29,.48,5.22);
  box(g,plastic,2,.98,-31.5,4.13,1.66,6.26,.25);
  text(g,'AMS1117',2.08,1.86,-31.63,4.94,1.19,PI/2,'#acafb1');
  for(let n=-1;n<=1;n++)box(g,silver,5.32,.36,-31.5+n*2,2.1,.53,1.13,.12);
  for(let j=0;j<3;j++){
    capacitor(g,9.69,-34.97+j*2.98,j===2?gold:dark);
    text(g,'C'+(j+1),7.49,.09,-34.97+j*2.98,1.74,1.06,PI/2);
    capacitor(g,-10.8+j*2.3,-31.3,edge,.88);
  }
  for(const s of signs){
    box(g,silver,s*9.76,.53,-38.09,1.68,.93,2.86,.17);
    box(g,s===1?metals(0x874344):metals(0x457e5d),s*9.76,.61,-38.09,1.69,.97,1.56,.15);
    text(g,s===1?'POWER':'RUN',s*7.72,.11,-38,4.51,1.11,-PI/2);
  }
  for(const s of signs){
    box(g,yellow,s*10.12,1.26,-3,2.26,2.46,15.22,.24);
    for(let n=0;n<6;n++)box(g,brass,s*10.12,4.02,-9.35+2.54*n,.58,7.2,.58,.09);
  }
  box(g,yellow,10.12,4.64,-8.08,2.8,5.9,5.03,.29);
  box(g,edge,10.12,7.58,-8.08,1.58,.19,3.31);
  text(g,'1 2 3 TX RX GND 5V',8.41,.1,-2.25,18.5,1.06,-PI/2);
  text(g,'25XX',-10.35,.12,8.56,5.86,1.78,PI/2);
  text(g,'24XX',-10.35,.12,15.42,5.86,1.78,PI/2);
  text(g,'CH341  Pro',0,.14,19.52,12.17,1.65);
  // The four 25-series row pairs sit directly beside the controller.
  box(g,black,0,4.75,3.81,15.99,9.38,29.25,.64);
  const plate=rect(0,0,15.74,29.18,.54);
  for(const s of signs){
    for(let j=0;j<8;j++){
      const z=-3.81+j*2.54,x=s*3.81;
      hole(plate,x,3.81-z,4.39,1.85,.11);
      box(g,ink,x,9.51,z,4.37,.32,1.83);
      box(g,edge,x,9.94,z+.33,3.86,1.04,.23,.085);
      box(g,silver,x,10.16,z-.47,3.86,.57,.15,.056);
    }
    fastener(g,0,10.77,3.81+s*12.62,0,.52);
  }
  extrude(g,insulator,plate,1.46,0,10,3.81,.1).rotation.x=-PI/2;
  box(g,black,0,10.58,3.81,3.2,.53,21.08,.23);
  text(g,'T E X T O O L',0,10.9,3.76,13,1.24,PI/2,'#676d74');
  box(g,insulator,0,9.35,-8.26,15.35,1.3,4.71,.22);
  box(g,black,0,9.48,16,15.64,1.58,4.5,.29);
  const hinge=group(body,6.83,10.24,16.12);
  cyl(hinge,silver,-.72,0,0,.72,3.52).rotation.z=PI/2;
  cyl(hinge,silver,0,0,7.2,.56,14.32).rotation.x=PI/2;
  box(hinge,plastic,0,0,16.21,3.98,3.98,8.21,1.85);
  ring(hinge,black,0,0,13.33,1.8,.24).rotation.x=0;
  const slots=group(body),highlight=new T.MeshBasicMaterial({color:0xbaff79});
  for(const s of signs)for(let j=0;j<4;j++){
    const z=-3.81+j*2.54;
    for(const d of signs){
      box(slots,highlight,s*3.81,10.86,z+d*.99,4.49,.08,.14);
      box(slots,highlight,s*3.81+d*2.19,10.86,z,.15,.08,2);
    }
  }
  batch(g);
  return {body,hinge,slots};
}

function adapter(root){
  const board=group(root),g=group(board);
  pcb(g,brass,0,-.72,0,35.06,14.06,1.24,.29);
  for(const y of [-1.37,-.1])pcb(g,mask,0,y,0,35,14,.18,.27);
  for(const side of signs){
    const n=side>0?8:4,cx=side>0?11.85:-9.89;
    const gap=side>0?4.45:2.96;
    for(let j=0;j<n;j++)for(const s of signs){
      const x=cx+(j-(n-1)*.5)*1.27;
      box(g,silverInk,x,.062,s*gap,.74,.1,2.29,.038);
      const d=side>0?j%4:3-j;
      wire(g,trace,[[x,-1.485,s*gap],[x-side*.85,-1.485,s*2.3],
        [6*side,-1.485,s*(d-1.5)*2.09],[3.81*side,-1.485,(1.5-d)*2.54]],.063);
    }
    for(const s of signs){
      box(g,silverInk,cx,.04,s*(gap-1.22),n*1.28,.084,.12);
      box(g,silverInk,cx+s*n*.64,.04,0,.12,.084,2*gap-2.44);
    }
    ring(g,print,cx+n*.5,.1,gap-1.89,.32,.067);
    for(const s of signs){
      const z=1.14*s;
      cyl(g,ink,-15.55,.018,z,.68,.11);
      ring(g,brass,-15.55,.075,z,.72,.134);
      ring(g,brass,-15.55,-1.5,z,.72,.134);
    }
    box(g,black,side*3.81,-2.42,0,2.32,1.92,10.06,.13);
    box(g,black,side*1.27,.88,0,2.49,1.78,10.08,.12);
  }
  text(g,'SOP16-8-DIP8 REV4',.8,.135,5.98,17.94,1.26,PI);
  text(g,'VDD',-15.36,.13,3.1,3.91,1.18,PI);
  text(g,'GND',-15.32,.13,-3.21,3.91,1.18,PI);
  for(let n=1;n<=8;n++){
    const [x,,z]=pad(n),s=Math.sign(x);
    text(g,String(n),s*5.35,.132,z,1.25,1.6,PI);
    solder(g,x,.06,z,.74);
    box(g,brass,x,-4.24,z,.59,9.29,.59,.088);
    box(g,contact,s*1.27,3.54,z,.61,7.86,.61,.08);
    cyl(g,silver,s*1.27,-1.58,z,.63,.23);
    ring(g,silver,s*1.27,-1.55,z,.59,.16);
  }
  batch(g);
  const idc=group(board);
  box(idc,black,0,3.96,0,5.45,7.62,10.3,.28);
  for(const s of signs){
    box(idc,insulator,0,7.48,s*5.23,6.51,4.19,.85,.15);
    box(idc,plastic,-2.75,3.99,s*3.91,.36,6.39,.71);
  }
  box(idc,insulator,0,7.09,0,6.3,1.3,10.71,.21);
  box(idc,insulator,0,9.31,0,6.3,1.42,11.23,.19);
  box(idc,plastic,0,10.19,0,3.8,.43,5.04,.09);
  for(let i=0;i<8;i++){
    const z=(3.5-i)*1.22;
    box(idc,i?ribbon:stripe,0,8.21,z,6.67,1.11,1.19,.31);
  }
  box(idc,stripe,2.78,4.51,3.85,.19,3.76,.86,.09);
  batch(idc);
  return {board,idc};
}


// A local section of the G31F PCB, rotated to put the package index at upper left.
function winbond(root){
  const chip=group(root);
  const pcbGreen=metals(0x115339,.2,.5);
  pcb(chip,pcbGreen,0,-.87,0,33,20,1.61,.31);
  const pattern=draw(1320,800,c=>{
    c.scale(40,40);c.translate(16.5,10);
    c.fillStyle='#105038';c.fillRect(-17,-11,34,22);
    for(const side of signs){
      for(let j=0;j<36;j++){
        const z=(j-17.5)*.35,x=4.3+rand()*3;
        c.beginPath();c.moveTo(x*side,z);
        c.lineTo((8+Math.abs(z)*.5)*side,z);c.lineTo(side*13,z+2.07);c.lineTo(side*17,z+2.07);
        c.strokeStyle='#093d2e';c.lineWidth=.183;c.stroke();
        c.strokeStyle='#35735a';c.lineWidth=.084;c.stroke();
        c.fillStyle='#b39251';c.beginPath();c.arc(x*side,z,.107,0,PI*2);c.fill();
        c.fillStyle='#183b2c';c.beginPath();c.arc(x*side,z,.072,0,PI*2);c.fill();
      }
    }
    c.strokeStyle='#dae2ca';c.lineWidth=.074;c.strokeRect(-3.15,-2.85,6.3,5.7);
    c.font='bold .89px Arial';c.fillStyle='#f5f4cf';c.fillText('U2',-.6,4.37);
    c.beginPath();c.arc(-3.68,-2.97,.23,0,PI*2);c.fill();
    for(let i=0;i<125;i++){
      c.fillStyle='#92a87a';c.beginPath();c.arc(rand()*32-16,rand()*19-9.5,.066,0,PI*2);c.fill();
    }
  });
  mesh(chip,new T.PlaneGeometry(33,20),new T.MeshStandardMaterial({map:pattern,roughness:.67}),0,0,0).rotation.x=-PI/2;
  for(const s of signs){
    for(let i=0;i<4;i++)capacitor(chip,6.68*s,(i-1.5)*1.42,i%2?black:plastic,.94);
    for(let j=0;j<6;j++)capacitor(chip,10.23*s,(j-2.5)*2.11,j%2?brass:plastic,.84);
    for(let j=-2;j<=2;j++)capacitor(chip,j*2.22,7.18*s,brass,.83);
  }
  box(chip,insulator,0,1.18,0,5.31,1.87,5.33,.23);
  text(chip,'winbond',0,2.13,-.66,3.21,.65,0,'#c9c9c3');
  text(chip,'25Q128JVSQ',0,2.13,.17,4.21,.62,0,'#d6d5cf');
  text(chip,'SOIC  8',0,2.135,1.08,2,.43,0,'#858581');
  cyl(chip,ink,-1.91,2.13,-1.91,.356,.056);
  ring(chip,dark,-1.91,2.17,-1.91,.346,.052);
  for(let n=1;n<=8;n++){
    const [x,,z]=leg(n),s=Math.sign(x);
    box(chip,brass,x,.048,z,1.57,.119,.75,.048);
    box(chip,silver,x,.165,z,1.33,.25,.65,.1);
    box(chip,silver,s*3.12,.68,z,.32,1.12,.43,.079).rotation.z=s*.19;
    box(chip,edge,s*2.76,1.12,z,.75,.23,.43,.072);
  }
  return batch(chip);
}
function makeClip(root){
  const clip=group(root),jaws=[];
  const pivot=group(clip,0,15.2,0);
  cyl(pivot,edge,0,0,0,1.67,8.29).rotation.x=PI/2;
  for(const side of signs){
    const jaw=group(pivot);
    jaws.push(jaw);
    const arm=group(jaw,side*5.25,11.29,0);
    arm.rotation.z=side*-.2;
    box(arm,insulator,0,0,0,4.12,26.1,7.86,.64);
    for(let j=0;j<9;j++)box(arm,plastic,side*2.05,1.76+j*1.12,0,.46,.66,7.01,.18);
    box(arm,plastic,0,13.28,0,2.54,2.14,6.55,.41);
    const nose=group(jaw,side*3.42,-5.93,0);
    box(nose,insulator,0,0,0,3.36,14.42,7.61,.51);
    box(nose,black,0,-6.68,0,2.32,3.46,6.42,.24);
    for(let j=0;j<5;j++)box(nose,plastic,0,-8.04,(j-2)*1.27,2.44,1.76,.36,.083);
    for(let j=0;j<4;j++){
      const z=(j-1.5)*1.27;
      box(jaw,contact,side*3.54,-13.57,z,.48,2.57,.61,.12);
      box(jaw,brass,side*3.55,-14.71,z,.92,.35,.58,.09);
    }
    box(jaw,insulator,side*1.19,0,side*1.81,4.47,5.47,3.76,.42);
    cyl(jaw,silver,0,0,side*4.09,.8,.49).rotation.x=PI/2;
    const z=side===-1?-1.88:1.88;
    if(side===-1){
      box(nose,stripe,-1.682,-3.52,z,.17,7.65,.89,.068);
      box(nose,stripe,0,-6.27,-3.32,2.35,1.28,.24,.09);
      label(nose,'1',0,-1.2,-3.87,1.57,2.33,'#e6e7de',true).rotation.y=PI;
    }
    batch(jaw);
  }
  const points=Array.from({length:151},(_,i)=>[-4.6+9.2*i/150,7.1+Math.sin(i*.31)*2.42,Math.cos(i*.31)*2.42]);
  wire(pivot,silver,points,.317);
  for(let k=0;k<8;k++){
    const side=k<4?-1:1,z=((k%4)-1.5)*1.24;
    wire(clip,k?ribbon:stripe,[[side*7.97,38.5,z],[side*7.99,41.65,z],[side*5.41,44.23,z],[side*2.63,46,z],[0,48,(k-3.5)*1.17]],.578);
  }
  return {clip,jaws};
}
function probe(root,isRed){
  const g=group(root),coat=isRed?metals(0xd42032,.09,.42):metals(0x191b21,.09,.52);
  cyl(g,silver,0,1.13,0,.271,2.26,.032);
  cyl(g,silver,0,4.52,0,.271,4.57);
  cyl(g,coat,0,8.31,0,1.16,3.02,.53);
  cyl(g,coat,0,12.53,0,1.53,5.48,1.16);
  cyl(g,coat,0,15.67,0,2.38,1.12,2.22);
  cyl(g,coat,0,24.3,0,1.76,16.68,1.76);
  for(let k=0;k<6;k++)ring(g,coat,0,18.25+k*1.36,0,1.76,.11);
  cyl(g,dark,0,33.11,0,1.04,1.18,1.67);
  wire(g,coat,[[0,33.62,0],[0,37,0],[2,45,0],[6,63,4],[0,98,5]],.62);
  return batch(g);
}

// Generate an eight-way flexible ribbon. Red is conductor 1 throughout.
// Each cross-section uses one axis across the ribbon to keep the strands parallel.
function makeRibbon(root){
  const bundle=group(root);
  let key='';
  const strands=Array.from({length:8},(_,i)=>mesh(bundle,new T.BufferGeometry(),i?ribbon:stripe));
  function route(points,normal){
    const next=points.flat().join(',')+normal;
    if(next===key)return;
    key=next;
    const path=new T.CatmullRomCurve3(points.map(p=>V(...p)));
    const sections=56,centers=path.getPoints(sections);
    const axes=centers.map((_,i)=>{
      const tangent=path.getTangent(i/sections);
      const axis=normal(i/sections);
      return axis.addScaledVector(tangent,-axis.dot(tangent)).normalize();
    });
    strands.forEach((o,i)=>{
      const pts=centers.map((c,j)=>c.clone().addScaledVector(axes[j],(3.5-i)*1.19));
      o.geometry.dispose();
      o.geometry=new T.TubeGeometry(new T.CatmullRomCurve3(pts),sections,.616,10,false);
    });
  }
  return {bundle,route};
}
export function kit(root){
  const hardware=programmer(root),adapterKit=adapter(root),clamp=makeClip(root),cable=makeRibbon(root);
  const chip=winbond(root);
  const probes=[probe(root,false),probe(root,true)];
  return {...hardware,...adapterKit,...clamp,...cable,chip,probes};
}
