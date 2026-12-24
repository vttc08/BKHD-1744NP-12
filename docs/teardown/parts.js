import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const PI = Math.PI;
export const metals = (color,metalness=0,roughness=.55) =>
  new T.MeshStandardMaterial({color,metalness,roughness});
export const silver=metals(0xc5c9cd,.84,.27), edge=metals(0x969a9d,.8,.38),
  gold=metals(0xe4ac55,.78,.31), screwMetal=metals(0xe1cdb0,.85,.25),
  black=metals(0x0b0d10,.09,.85), ink=new T.MeshBasicMaterial({color:0x08090d,toneMapped:false}),
  plastic=metals(0x181a1f,.09,.7), shell=metals(0x898d95,.74,.38),
  rail=metals(0x70767e,.79,.34), dark=metals(0x323639,.62,.46),
  print=metals(0xeae9de,.16,.56), yellow=metals(0xf5bf12,.1,.42),
  red=metals(0xb32019,.17,.45), blue=metals(0x13449b,.24,.38);

let seed=12346;
export function rand(){seed=(seed*16807)%2147483647;return seed/2147483647}
export function draw(w,h,fn){
  const c=document.createElement('canvas');
  c.width=w;c.height=h;
  const ctx=c.getContext('2d');
  fn(ctx);
  const t=new T.CanvasTexture(c);
  t.colorSpace=T.SRGBColorSpace;
  t.anisotropy=4;
  return t;
}
const grain=draw(512,512,c=>{
  const pixels=c.createImageData(512,512);
  for(let i=0;i<pixels.data.length;i+=4){
    const k=211+rand()*44;
    pixels.data.set([k,k,k,255],i);
  }
  c.putImageData(pixels,0,0);
});
grain.wrapS=grain.wrapT=T.RepeatWrapping;
grain.repeat.set(.012,.012);
for(const m of [shell,rail]){
  m.map=grain;
  m.bumpMap=grain;
  m.bumpScale=.052;
}

export function group(parent,x=0,y=0,z=0){
  const g=new T.Group();
  parent.add(g);g.position.set(x,y,z);
  return g;
}
export function mesh(parent,geometry,material,x=0,y=0,z=0){
  const obj=new T.Mesh(geometry,material);
  obj.position.set(x,y,z);
  parent.add(obj);return obj;
}
const unitBox=new T.BoxGeometry();
export function box(parent,material,x,y,z,w,h,d,r=0){
  if(r) return mesh(parent,new RoundedBoxGeometry(w,h,d,2,r),material,x,y,z);
  const o=mesh(parent,unitBox,material,x,y,z);
  o.scale.set(w,h,d);return o;
}
export function cyl(parent,material,x,y,z,r,h,r2=r,n=32){
  return mesh(parent,new T.CylinderGeometry(r,r2,h,n),material,x,y,z);
}
export function ring(parent,material,x,y,z,r,t){
  const o=mesh(parent,new T.TorusGeometry(r,t,8,36),material,x,y,z);
  o.rotation.x=PI/2;
  return o;
}
export function rect(x,y,w,h,r=.1,path=new T.Shape()){
  let a=x-w/2,b=x+w/2,c=y-h/2,d=y+h/2;
  path.moveTo(a+r,c);path.lineTo(b-r,c);path.quadraticCurveTo(b,c,b,c+r);
  path.lineTo(b,d-r);path.quadraticCurveTo(b,d,b-r,d);
  path.lineTo(a+r,d);path.quadraticCurveTo(a,d,a,d-r);
  path.lineTo(a,c+r);path.quadraticCurveTo(a,c,a+r,c);path.closePath();
  return path;
}
export function hole(shape,x,y,w,h,r=.45){
  shape.holes.push(rect(x,y,w,h,r,new T.Path()));
}
export function circle(shape,x,y,r){
  const cut=new T.Path();cut.absarc(x,y,r,0,2*PI,true);shape.holes.push(cut);
}
export function extrude(g,mat,shape,depth,x,y,z,b=.08){
  const geo=new T.ExtrudeGeometry(shape,{depth:depth-2*b,bevelEnabled:!!b,
    bevelSegments:2,bevelThickness:b,bevelSize:b,curveSegments:10});
  geo.translate(0,0,-depth/2+b);
  return mesh(g,geo,mat,x,y,z);
}
export function wire(g,m,points,r){
  return mesh(g,new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p))),48,r,8,false),m);
}
export function label(g,txt,x,y,z,w,h,color='#f4f1e8',front=false){
  const map=draw(512,96,c=>{
    c.fillStyle=color;c.font='bold 78px Arial';
    c.textAlign='center';c.textBaseline='middle';
    c.scale(468/c.measureText(txt).width,1);
    c.fillText(txt,256*c.measureText(txt).width/468,52);
  });
  const o=mesh(g,new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({
    map,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1
  }),x,y,z);
  if(!front)o.rotation.x=-PI/2;
  return o;
}

// Bake static subassemblies into a small set of batches, keeping moving parts independent.
export function batch(g){
  g.updateWorldMatrix(true,true);
  const inv=g.matrixWorld.clone().invert(), byMaterial=new Map();
  g.traverse(o=>{
    if(!o.isMesh)return;
    const a=byMaterial.get(o.material) || [];
    const geo=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();
    const transform=new T.Matrix4().multiplyMatrices(inv,o.matrixWorld);
    geo.applyMatrix4(transform);
    // Baking a mirrored extrusion requires reversing triangle winding as well.
    if(transform.determinant()<0)for(const a of Object.values(geo.attributes)){
      const {array,itemSize}=a;
      for(let i=0;i<array.length;i+=itemSize*3)for(let k=i;k<i+itemSize;k++)
        [array[k],array[k+itemSize]]=[array[k+itemSize],array[k]];
    }
    a.push(geo);byMaterial.set(o.material,a);
  });
  g.clear();
  for(const [m,geos] of byMaterial){
    const merged=mergeGeometries(geos);
    mesh(g,merged,m);
    geos.forEach(geo=>geo.dispose());
  }
  return g;
}

const screwTemplate=new T.Group();
{
  const s=screwTemplate;
  cyl(s,edge,0,-2.95,0,1.25,5.8,1.04);
  for(let i=0;i<10;i++)cyl(s,silver,0,-.48-i*.53,0,1.18,.35,1.43,16);
  cyl(s,screwMetal,0,.11,0,2.63,.52,2.74);
  const head=new T.Shape();head.absarc(0,0,2.33,0,2*PI);
  const cross=new T.Path();
  for(let n=0;n<4;n++){
    for(const [x,z] of [[-.41,1.81],[.41,1.81],[.44,.78],[.78,.44]]){
      const a=n*PI/2, u=Math.cos(a)*x+Math.sin(a)*z, v=-Math.sin(a)*x+Math.cos(a)*z;
      if(!cross.curves.length && !n && x<0)cross.moveTo(u,v);else cross.lineTo(u,v);
    }
  }
  cross.closePath();head.holes.push(cross);
  extrude(s,screwMetal,head,.76,0,.63,0,.17).rotation.x=-PI/2;
  cyl(s,ink,0,.46,0,2,.06);
  ring(s,silver,0,.28,0,2.51,.14);
  batch(s);
}
export function fastener(parent,x,y,z,rz=0,size=1){
  const o=group(parent,x,y,z);o.rotation.x=rz;
  const s=screwTemplate.clone();o.add(s);
  s.scale.setScalar(size);s.rotation.y=.18+rand()*.65;
  return o;
}
