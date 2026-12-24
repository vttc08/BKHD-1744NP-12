import * as T from 'three';
import {PI,rand,draw,metals,group,box,cyl,ring,wire,label,mesh,extrude,rect,circle,
  fastener,batch,black,ink,silver,edge,gold,plastic,print,yellow,red,dark} from './parts.js';

const mask=metals(0x10583f,.13,.68),ramPCB=metals(0x144831,.08,.65);
const chip=metals(0x151618,.025,.81),solder=metals(0xcac8bc,.69,.34);
const pins=[[-56,-44],[-56,44],[56,-52],[56,56]];
const holes=[[-26,-21],[-26,29],[10,-21],[10,29]];
const socketPoints=[[-43,-51],[-17,-52],[5,-52],[39,-52],
  [-36,52],[-20,52],[1,52],[18,52],[34,52],[49,52]];

// Fine copper tracks, component footprints, vias and solder pads on both faces.
function solderMask(g,back){
  const pattern=draw(2048,2048,c=>{
    c.scale(2048/120,2048/120);c.translate(60,60);
    c.fillStyle=back?'#085137':'#104b36';c.fillRect(-60,-60,120,120);
    for(let i=0;i<135;i++){
      const x=rand()*120-60,z=rand()*120-60;
      c.save();c.translate(x,z);c.rotate(Math.floor(rand()*4)*PI/2);
      const width=4+rand()*19,offset=rand()*7+2;
      for(let j=0;j<5;j++){
        const d=j*.47;
        c.beginPath();c.moveTo(0,d);c.lineTo(width*.4-d*.4,d);
        c.lineTo(width*.4+offset-d*.4,d+offset);c.lineTo(width+offset,d+offset);
        c.lineWidth=.34;c.strokeStyle='#0a4c3bbe';c.stroke();
        c.lineWidth=.128;c.strokeStyle='#489876a8';c.stroke();
        c.beginPath();c.arc(0,d,.18,0,2*PI);c.fillStyle='#05281e';c.fill();
      }
      c.restore();
    }
    for(let i=0;i<1050;i++){
      const x=rand()*118-59,z=rand()*118-59;
      c.fillStyle='#b09759';c.beginPath();c.arc(x,z,.16,0,PI*2);c.fill();
      c.fillStyle='#112822';c.beginPath();c.arc(x,z,.1,0,PI*2);c.fill();
    }
    for(let i=0;i<190;i++){
      const x=rand()*115-58,z=rand()*112-56;
      if(back && x< -47 && z< -13 && z> -32) continue;
      c.save();c.translate(x,z);c.rotate(rand()>.5?PI/2:0);
      for(let n=0;n<Math.floor(1+rand()*6);n++){
        c.strokeStyle='#b2cbad';c.lineWidth=.095;c.strokeRect(0,0,1.15,2.38);
        c.fillStyle='#0c281b';c.fillRect(.08,.07,1,2.24);
        c.fillStyle='#aaa892';c.fillRect(.15,.21,.86,.51);c.fillRect(.15,1.61,.86,.51);
        c.fillStyle=rand()<.7?'#ac926d':'#202624';c.fillRect(.23,.68,.7,1.05);
        c.translate(1.34,0);
      }
      c.fillStyle='#dfdeca';c.font='.88px monospace';
      c.fillText((i%2?'C':'R')+i,0,2);c.restore();
    }
    for(const [x,z] of [...holes,...pins]){
      c.fillStyle='#0c402d';c.beginPath();c.arc(x,z*(back?-1:1),3.9,0,PI*2);c.fill();
    }
    if(back){
      c.fillStyle='#104d3b';c.fillRect(-59.8,-26,10,8);
      c.strokeStyle='#eff1d3';c.lineWidth=.12;c.strokeRect(-59.1,-26.4,6.3,8.6);
      c.fillStyle='#faf6d8';c.font='bold 1.86px Arial';c.fillText('U2',-52.2,-21.4);
      c.font='bold 1.2px Arial';c.fillText('CPU_FAN',48,33);
      c.fillText('SIM1',36,40);c.fillText('94V-0',19,38);
      for(let i=0;i<4;i++){
        for(let j=0;j<8;j++){
          c.fillStyle='#c0ccbc';c.beginPath();
          c.arc(1.8+i*15.8+j*1.2,-54+(j%2)*2,.57,0,PI*2);c.fill();
        }
      }
    }
  });
  const faceMat=new T.MeshStandardMaterial({map:pattern,roughness:.77,metalness:.11});
  const pcb=rect(0,0,120,120,2);
  for(const [x,z] of [...pins,...holes]){
    const a=back?-z:z;
    circle(pcb,x,-a,1.89);
    ring(g,gold,x,.04,a,2.5,.64).scale.z=.24;
  }
  const surface=new T.ShapeGeometry(pcb);
  const {position,uv}=surface.attributes;
  for(let i=0;i<uv.count;i++)uv.setXY(i,position.getX(i)/120+.5,position.getY(i)/120+.5);
  mesh(g,surface,faceMat).rotation.x=-PI/2;
  for(let j=0;j<56;j++){
    const x=rand()*108-54,z=rand()*110-55;
    if(back && x< -42 && z< -10 && z> -37)continue;
    if([...pins,...holes].some(([a,b])=>Math.hypot(x-a,z-(back?-b:b))<6))continue;
    const n=Math.floor(rand()*4+1);
    for(let i=0;i<n;i++){
      const a=x+i*1.36;
      box(g,solder,a,.17,z,.87,.31,1.86);
      box(g,rand()<.47?plastic:gold,a,.29,z,.83,.37,1.07);
    }
  }
}
function ic(g,x,z,w,d,legs,four=false,h=1.2){
  box(g,chip,x,h/2+.18,z,w,h,d,.17);
  for(let i=0;i<legs;i++)for(const s of [-1,1]){
    box(g,solder,x+(i-(legs-1)*.5)*w*.87/legs,.25,z+s*(d/2+.36),w*.53/legs,.35,1.04);
    if(four)box(g,solder,x+s*(w/2+.36),.25,z+(i-(legs-1)*.5)*d*.87/legs,1.04,.35,d*.53/legs);
  }
}
function cpuSide(g){
  solderMask(g,true);
  for(let i=0;i<4;i++){
    const x=1.9+i*16.2;
    ic(g,x,-29,8.25,8.25,14,true);
    box(g,edge,x-6,1,-34.5,3.8,2.2,3.74,.35);
    label(g,'1R0',x-6,2.2,-34.5,2.91,1.35,'#272726');
    for(let j=-1;j<2;j++){
      box(g,silver,x+j*2.6,.43,-41,2.11,.77,4);
      box(g,gold,x+j*2.6,.67,-41,2.09,.78,2.53);
    }
    ic(g,x+1,-20,5.15,4.15,4);
  }
  for(const [x,z] of socketPoints){
    for(let j=0;j<7;j++)for(const s of [-1,1])
      cyl(g,silver,x+j*1.36-4,.26,-z+s*2,.47,.45,.6,8);
  }
  ic(g,42,7,14,14,30,true);
  label(g,'ITE',42,1.45,7,7,4,'#757776');
  ic(g,-38,-36,5.8,4.91,6,true);
  ic(g,-55,23,3.67,3,6,true);
  ic(g,41,31,4.2,4.1,5,true);
  box(g,edge,39,1,51.4,17,1.8,16.25,.48);
  box(g,black,39,1.96,57.4,14.76,.27,1.65);
  for(let j=0;j<5;j++)cyl(g,dark,33+3*j,1.94,48.6,.64,.22);
  box(g,print,58,2,35,3.7,4,9.3,.37);
  for(let j=0;j<3;j++)box(g,dark,58,4.11,32.75+2.25*j,2,.11,1);
  // U2 is on the left with USB along the near edge, as in the marked photograph.
  const flash=group(g,-56,-.025,-22.1);
  ic(flash,0,0,5.33,5.55,4,false,1.61);
  for(const s of [-1,1])for(let j=0;j<4;j++){
    box(flash,silver,(j-1.5)*1.16,.65,s*2.9,.58,.87,.53,.1);
  }
  cyl(flash,ink,-1.96,1.807,2.09,.31,.065);
  label(flash,'winbond',0,1.813,-.76,4.39,.97,'#b0b0a6');
  label(flash,'25Q128',0,1.813,.39,3.8,.8,'#9f9f97');
  for(const s of [-1,1])for(let j=0;j<3;j++){
    box(g,solder,-58+1.43*j,.27,-22+s*5.56,1,.51,1.81);
    box(g,plastic,-58+1.43*j,.42,-22+s*5.56,.92,.54,1.14);
  }
  const cpu=group(g,-8,0,-4);
  box(cpu,metals(0x103736,.37,.39),0,.7,0,25.2,1.36,49.73,.68);
  const border=rect(0,0,24.82,49.4,1.2);
  border.holes.push(rect(0,0,17.9,43.44,2));
  extrude(cpu,edge,border,.53,0,1.63,0,.08).rotation.x=-PI/2;
  const silicon=metals(0x435060,.84,.18);
  for(const [z,d] of [[3.19,16.74],[-12.65,6.83]]){
    box(cpu,silver,0,1.97,z,11.36,1.35,d,.32);
    box(cpu,silicon,0,2.74,z,10.86,.32,d-.46,.15);
  }
}
function modules(g,assembly){
  const holder=group(assembly,0,-3,0),clips=[];
  const ramPivot=group(holder,-44,8.5,-9);
  const ram=group(ramPivot,44,-8.5,9);
  for(const y of [4.4,8.5]){
    const x=y>6?-31:-20;
    box(g,plastic,x-15,y-1.62,-9,5.71,4,70.6,.31);
    box(g,gold,x-12.72,y,-9,1.4,.61,66);
    const card=y>6?ram:g;
    box(card,ramPCB,x,y,-9,26.7,1,67.5,.31);
    for(const s of [-1,1]){
      const clip=y>6?group(holder):g;
      if(y>6)clips.push(clip);
      box(clip,silver,x-.5,y+.31,-9+s*34.46,27,1,1.2,.18);
      box(clip,silver,x+6.6,y+1.02,-9+s*33.87,3.82,1.28,2.3,.27);
    }
    for(let j=0;j<4;j++)for(const a of [-5.25,5.49]){
      box(card,chip,x+a,y+1.29,-32.31+j*15.54,9.69,1.52,12.89,.28);
      for(let i=0;i<4;i++)box(card,solder,x+a+i*1.52-2,y+.66,-25.11+j*15.54,.7,.4,.64);
    }
    for(let i=0;i<71;i++)box(card,gold,x-12.44,y+.52,-41+i*.915,1.75,.07,.42);
  }
  batch(ram);
  const drivePivot=group(holder,42,4.66,-54);
  const drive=group(drivePivot,-42,-4.66,54);
  box(g,black,42,2,-54,23.4,4.22,5.23,.33);
  cyl(g,gold,42,2.13,23.6,2.78,4.25);
  box(drive,ramPCB,42,4.66,-15.67,22,1.12,79.8,.45);
  for(let j=0;j<4;j++)box(drive,chip,42,6,-43+j*17.6,17.6,1.51,15.31,.25);
  box(drive,print,42,6.86,-15.66,18.46,.16,67.36,.079);
  const sticker=group(drive,42,6.98,-15.66);sticker.rotation.y=PI/2;
  box(sticker,chip,-25.9,0,0,11,.06,16);
  label(sticker,'M.2',-26,.06,0,8.73,4.26);
  label(sticker,'NVMe SSD',-3,.06,-4,28,4.97,'#121b20');
  label(sticker,'PCIe   /   2280',-5,.06,2,23,2.87,'#28313c');
  for(let j=0;j<14;j++)box(sticker,black,16+j*1.04,.05,.38,rand()*.63+.15,.08,13);
  ring(drive,gold,42,5.35,23.34,2.6,.44);
  for(let i=0;i<47;i++){
    if(i===36||i===37)continue;
    box(drive,gold,32.56+i*.41,5.26,-54.3,.25,.09,2.5);
  }
  batch(drive);
  const bolt=fastener(holder,42,5.52,23.34,0,.82);
  return {ram,ramPivot,clips,drive,drivePivot,bolt};
}
function memorySide(g){
  solderMask(g,false);
  for(let j=0;j<6;j++){
    box(g,edge,19,2,-25.7+j*7.47,6.32,4,6.71,.44);
    label(g,'R15',19,4.13,-25.7+j*7.47,5,2.21,'#353734');
    ic(g,13.12,-25.7+j*7.47,3.4,4.61,3);
  }
  for(let j=0;j<4;j++)ic(g,-4+j*15.87,35.21,14.7,7.57,12,false,3.81);
  for(let j=0;j<3;j++){
    const x=[-32,-8,19][j];
    cyl(g,edge,x,3.7,-47.81,3.14,7.48);
    cyl(g,silver,x,7.68,-47.81,3.05,.51);
    label(g,'6.3V',x,7.98,-47.81,3.75,1.88,'#9b3b28');
  }
  box(g,black,-57,4,-14,5.3,8.2,14.2,.52);
  box(g,ink,-57,8.16,-14,2.94,.41,12.85);
  box(g,print,-57,3,1,5.2,6.2,10);
  for(let i=0;i<4;i++)box(g,dark,-57,6.2,-2.45+i*2.3,2.78,.28,1.5);
  box(g,print,23,2.06,24,4.5,4,5);
  cyl(g,yellow,-35,17,50,10.47,3.4,10.57,52);
  cyl(g,yellow,-35,18.8,50,10.21,.6,10.47,52);
  for(let i=0;i<2;i++)wire(g,i?red:black,[
    [-29+i,17,48],[-22+i,15,47],[-10+i,6,41],[13+i,4,40],[26+i,5,33],[24+i,4,25]
  ],.51);
  label(g,'BKHD-1744NP-12',28,.1,-9,30,2,'#dae8df').rotation.z=PI/2;
}

export function motherboard(parent,housing){
  const screws=[],board=group(parent),staticPCB=group(board);
  const f=group(staticPCB,0,-3,0),b=group(staticPCB,0,-4.56,0);b.rotation.x=PI;
  const substrate=rect(0,0,120,120,2);
  for(const [x,z] of [...pins,...holes])circle(substrate,x,-z,1.9);
  extrude(staticPCB,mask,substrate,1.5,0,-3.78,0,0).rotation.x=-PI/2;
  const upgrade=modules(f,board);
  memorySide(f);cpuSide(b);
  for(const [x,z] of pins){
    screws.push(fastener(board,x,-2.39,z));
    ring(f,silver,x,.23,z,3,.43);
    cyl(housing,gold,x,-5.7,z,2.47,2.31);
  }
  batch(staticPCB);
  return {board,screws,upgrade};
}
