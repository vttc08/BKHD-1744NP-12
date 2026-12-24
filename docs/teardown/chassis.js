import * as T from 'three';
import { PI,black,ink,plastic,silver,edge,rail,shell,dark,print,blue,red,gold,yellow,
  group,box,cyl,ring,extrude,rect,hole,circle,batch,fastener,metals,label,mesh } from './parts.js';

const signs=[-1,1];
const frontDisc=(g,m,x,y,z,r,h)=>{const o=cyl(g,m,x,y,z,r,h);o.rotation.x=PI/2;return o;};
const legend=(g,t,x,y,w,h=2.7)=>label(g,t,x,y,.86,w,h,'#eeeeeb',true);
const frame=(g,m,x,y,z,w,h,t,d)=>{
  for(const s of signs){
    box(g,m,x+s*(w-t)/2,y,z,t,h,d);
    box(g,m,x,y+s*(h-t)/2,z,w-2*t,t,d);
  }
};
function recess(g,x,y,z,angle=0){
  const r=group(g,x,y,z);r.rotation.x=angle;
  cyl(r,ink,0,-.2,0,3.21,.43);
  ring(r,edge,0,.014,0,3.12,.18);
}
function cooler(g){
  // The upper sheet and the perforations are one solid. A dark fan sits behind it.
  const lid=rect(0,0,157.4,124.6,1.65);
  for(let k=0;k<6;k++)for(let j=0;j<4;j++){
    const inner=2.1+k*6.59,outer=inner+3.68,theta=j*PI/2;
    const a=PI/4-Math.asin(1.53/outer),b=PI/4-Math.asin(1.48/inner);
    const p=new T.Path();p.absarc(0,0,outer,theta-a,theta+a,false);
    p.absarc(0,0,inner,theta+b,theta-b,true);p.closePath();lid.holes.push(p);
  }
  for(const x of [-74.5,74.5])for(const z of [-53,53]){
    circle(lid,x,z,3.1);
    recess(g,x,-27.45,z,PI);
    fastener(g,x,-27.45,z,PI);
  }
  extrude(g,shell,lid,1.48,0,-27.05,0,.145).rotation.x=PI/2;
  cyl(g,ink,0,-24,0,42,1);
  cyl(g,black,0,-25.25,0,12.6,1.65);
  for(let n=0;n<9;n++){
    const blade=group(g);blade.rotation.y=n*PI/4.5;
    const shape=new T.Shape();
    shape.moveTo(3,10);shape.bezierCurveTo(4,18,14,33,2,38);
    shape.lineTo(-10,36);shape.bezierCurveTo(-4,30,-13,18,-5,9);shape.closePath();
    extrude(blade,dark,shape,.65,0,-25.63,0,.1).rotation.x=PI/2;
  }
  box(g,dark,0,-9.3,0,151,4.9,123.5);
  box(g,dark,0,-7.05,0,139,.66,120);
  box(g,edge,-8,-6.05,4,30,2.2,51);
  for(let i=-3;i<=3;i++){
    const x=i*21.3;
    box(g,dark,x,-18,0,3.25,15.3,122.6);
    box(g,dark,x,-24.3,0,11,2.15,122.6);
    for(const sign of signs){
      box(g,ink,0,-18.8,sign*58,135,14.86,.4);
      box(g,rail,x,-18,sign*61.35,3.25,15.3,.21);
      box(g,rail,x,-24.3,sign*61.35,11,2.15,.21);
    }
    for(let t=-2;t<=2;t++)box(g,rail,x+t*2.25,-25.68,0,1,1,123.3);
    for(let t of [-2,-1,1,2]){
      const dx=x+t*3.92;
      if(Math.abs(dx)>72) continue;
      box(g,dark,dx,-14.85,0,1.42,8.65,122.6);
      for(const sign of signs)box(g,rail,dx,-14.85,sign*61.35,1.42,8.65,.21);
    }
  }
}
function rails(g){
  for(const side of signs){
    const r=group(g);r.scale.x=side;
    const body=rect(78,0,21.8,55,8.8);
    hole(body,80.7,0,6.8,43,3.3);
    extrude(r,rail,body,123,0,0,0,.16);
    box(r,ink,80.7,0,0,7.3,44,121);
    box(r,dark,78.1,0,0,3,43,120);
    for(let i=-8;i<=8;i++){
      box(r,rail,89,i*2.18,0,1.3,1.33,122.9,.38);
      box(r,ink,88.94,i*2.18+1.06,0,.2,.88,122.8);
    }
    for(let i=-4;i<6;i++)box(r,dark,66.8,7+i*3.16,0,1.45,1.1,122.9);
    box(r,dark,79.2,27.45,0,1.6,.38,122.9);
    box(r,dark,79.35,-27.45,0,1.5,.38,122.9);
    box(r,edge,77.9,27.52,0,1.15,.45,123);
    for(let z of [-47.5,47.5])cyl(r,ink,72,27.49,z,1.52,.24);
  }
}
function bottom(cover,hardware){
  const lid=rect(0,0,153,124.7,1.4);
  for(const x of [-72,72])for(const z of [-47.5,47.5]){
    circle(lid,x,z,3);
    recess(cover,x,28.45,z);
    hardware.push(fastener(cover.parent,x,28.54,z));
    const a=Math.sign(x)*56;
    cyl(cover,black,a,28.88,z,6.62,1.6,6.75);
    cyl(cover,plastic,a,29.92,z,6.13,1.1,6.6);
    ring(cover,black,a,30.46,z,5.49,.2);
  }
  extrude(cover,shell,lid,1.34,0,28.1,0,.14).rotation.x=-PI/2;
  batch(cover);
}
function usb(g,x){
  box(g,edge,x,-5,-8.55,14.45,16.2,16.9,.5);
  for(const y of [-9.22,-.78]){
    box(g,ink,x,y,.04,13.9,7.6,1,.53);
    box(g,blue,x,y-.66,.63,11.8,2.08,.55,.12);
    for(let i=-1.5;i<=1.5;i++)box(g,gold,x+i*2.84,y+.42,.65,1.1,.21,.4);
    for(let i of [-1,1])box(g,dark,x+3*i,y+2.48,.61,1.8,1.06,.37);
    frame(g,silver,x,y,.83,14.3,7.98,.45,.6);
  }
  box(g,silver,x,-5,.61,14.45,1.76,1,.18);
}
function display(g){
  box(g,edge,5,-5.75,-8.1,18,18,15.4,.35);
  for(const hdmi of [true,false]){
    const w=hdmi?7.45:8.76,h=hdmi?2.9:3.55,y=hdmi?-1.08:-12;
    const outline=new T.Shape();
    outline.moveTo(-w,-h);outline.lineTo(w,-h);outline.lineTo(w,h-1.85);
    outline.lineTo(w-1.85,h);outline.lineTo(-w+(hdmi?1.85:0),h);
    outline.lineTo(-w,h-1.85);outline.closePath();
    extrude(g,silver,outline,1.18,5,y,.29,.08);
    const insert=extrude(g,ink,outline,.58,5,y,.78,0);
    insert.scale.set(.91,.84,1);
    box(g,plastic,5,y-.4,1.16,w*1.51,1.16,.3);
    for(let i=-8;i<9;i++)box(g,gold,5+i*.62,y+.23,1.15,.32,.13,.3);
  }
}
function front(shield,ports,s){
  for(const x of [-46,-18]){
    hole(s,x,-5,15.1,16.95,1.25);
    usb(ports,x);legend(shield,'USB',x,6.54,7.1);
  }
  circle(s,-32,-.75,4.36);
  frontDisc(ports,black,-32,-.75,-2.2,4.15,5.9);
  frontDisc(ports,silver,-32,-.75,.65,3.92,.85);
  label(ports,'⏻',-32,-.75,1.17,5.7,6.2,'#1a1e23',true);
  circle(s,-57,1.42,1.63);
  frontDisc(ports,ink,-57,1.42,-.67,1.68,.97);
  legend(shield,'CLR CMOS',-58,6.5,12,2.04);
  legend(shield,'HDMI',5,5.51,7.35,2.35);
  legend(shield,'DP',5,-6.48,4.32,2.7);
  hole(s,5,-1,15.3,6.25,1.7);hole(s,5,-12,18.4,7.92,1.7);
  display(ports);
  hole(s,40,5,16.3,3,1.45);
  frontDisc(shield,black,40,5,.84,4.42,.15).scale.set(1.66,1,.83);
  box(shield,ink,40,5,1.1,15.95,2.23,.51,.34);
  box(shield,edge,40,5.2,1.37,9.6,.26,.11);
  legend(shield,'SIM',40,-1.85,6.5);
  for(const x of [28,54]){
    circle(s,x,-12.38,3.55);frontDisc(shield,dark,x,-12.38,.54,3.3,1.3);
    for(let i=1;i<=3;i++){
      mesh(shield,new T.TorusGeometry(.84*i,.14,6,12,PI*.56),print,x,-21,.94).rotation.z=.22*PI;
    }
  }
}
function socket(g,x,com=false){
  const w=com?14.8:16.05;
  box(g,edge,x,-4.16,-9.47,w,13.4,20.1,.38);
  box(g,silver,x,-4.16,.53,w-.16,13.22,.78,.34);
  box(g,ink,x,-3.73,1,12.92,8.79,.42,.38);
  box(g,black,x,-8.09,1,6.6,2.83,.36);
  box(g,plastic,x,-7.66,1.2,4.95,1.58,.16);
  for(let t=0;t<8;t++)box(g,gold,x+(t-3.5)*1.23,-1.22,1.22,.33,2.63,.19);
  for(const side of signs){
    box(g,black,x+side*6.33,-4.51,1.04,1.1,2.7,.5);
    if(!com){
      box(g,black,x+side*5.4,-8.84,1,4.11,2.53,.61,.29);
      box(g,side===1?yellow:metals(0x78b84b),x+side*5.4,-8.84,1.39,3.07,1.65,.32,.13);
    }
  }
}
function lan(shield,ports,s){
  hole(s,-20,-4.16,65,14.15,.3);
  for(let i=0;i<4;i++){
    const x=-20+(i-1.5)*16.05;
    socket(ports,x);
    legend(shield,'ETH'+(3-i),x,6.25,8.36);
  }
  circle(s,19.85,-3,4.8);legend(shield,'DC  IN',19.85,6.25,9);
  box(ports,dark,19.85,-3,-6,11.62,11.64,13,.52);
  frontDisc(ports,silver,19.85,-3,.65,4.34,1.3);
  frontDisc(ports,ink,19.85,-3,1.36,3.86,.27);
  frontDisc(ports,gold,19.85,-3,1.61,1.26,.62);
  hole(s,35.4,-4.16,15.5,14.15,.24);
  socket(ports,35.4,true);legend(shield,'COM',35.4,6.25,7.8);
  for(const y of [-6.54,-1.49]){
    circle(s,47.62,y,1.75);
    frontDisc(ports,black,47.62,y,.15,1.67,1.66);
    frontDisc(ports,y<-5?metals(0x448441):red,47.62,y,1,1.19,1);
  }
}

function io(root,board,isUSB){
  const z=isUSB?-62.37:62.37;
  const base=group(root,0,0,z),ports=group(board,0,0,z);
  base.rotation[isUSB?'x':'z']=PI;ports.quaternion.copy(base.quaternion);
  const panel=group(base),screws=[];
  const shape=rect(0,-7.94,154,38.94,1.4);
  frame(panel,print,0,-7.94,.789,136,36.15,.32,.08);
  for(const x of [-68,68])for(const y of [-21.5,5.5]){
    circle(shape,x,y,3.19);
    recess(panel,x,y,.88,PI/2);
    screws.push(fastener(base,x,y,1,PI/2));
  }
  (isUSB?front:lan)(panel,ports,shape);
  extrude(panel,shell,shape,1.5,0,0,0,.12);
  batch(panel);
  return {panel,screws};
}
export function chassis(root,board){
  const base=group(root),cover=group(root),screws=[];
  rails(base);cooler(base);
  batch(base);
  bottom(cover,screws);
  return {base,cover,screws,usb:io(root,board,true),lan:io(root,board,false)};
}
