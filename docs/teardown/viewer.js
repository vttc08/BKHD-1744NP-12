import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { group,PI } from './parts.js';
import { chassis } from './chassis.js';
import { motherboard } from './board.js';

const rad = PI/180, vec=(...p)=>new T.Vector3(...p);
const clamp=n=>Math.max(0,Math.min(1,n));
const ease=n=>n*n*(3-2*n);
const ramp=(value,min=0,max=1)=>ease(clamp((value-min)/(max-min)));
const mix=(a,b,t)=>a+(b-a)*t;
const orient=(pitch,yaw,upsideDown=false)=>{
  const q=new T.Quaternion().setFromEuler(new T.Euler(pitch*rad,yaw*rad,0,'XYZ'));
  return upsideDown?q.multiply(new T.Quaternion().setFromAxisAngle(vec(1,0,0),PI)):q;
};
// Coordinates are in millimetres. From the memory side, +Z points toward Ethernet.
const shots=[
  [orient(29,-31,true),250,203],
  [orient(54,23),254,215],
  [orient(79,0),220,185],
  [orient(10,-12,true),251,145],
  [orient(10,168,true),251,145],
  [orient(78,0),216,180],
  [orient(86,0,true),174,167],
  [orient(62,-18,true),179,180,[-3,-6,0]]
];
export function createViewer(stage,report){
  const canvas=stage.querySelector('canvas'),overlay=stage.querySelector('.overlay');
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance'});
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(28,1,2,1500);
  const env=new RoomEnvironment();
  const pmrem=new T.PMREMGenerator(renderer);
  scene.environment=pmrem.fromScene(env,.04).texture;
  scene.environmentIntensity=.42;
  env.dispose();pmrem.dispose();
  function light(color,strength,x,y,z){
    const l=new T.DirectionalLight(color,strength);
    l.position.set(x,y,z).multiplyScalar(44);scene.add(l);
    if(strength>1.5){
      renderer.shadowMap.enabled=true;
      renderer.shadowMap.type=T.PCFSoftShadowMap;
      l.castShadow=true;
      Object.assign(l.shadow.camera,{near:10,far:540,left:-123,right:123,top:123,bottom:-123});
      l.shadow.mapSize.set(1536,1536);
      l.shadow.normalBias=.13;l.shadow.bias=-.00018;
    }
  }
  light(0xfff9ef,2.14,-4,6,3);
  light(0xe1ecff,1.35,3,2,-3);
  light(0xe6efff,.24,4,-1,3);
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=.93;
  // A nearby soft highlight keeps the machined faces distinct as the case turns.
  const rim=new T.PointLight(0xe0ebff,17000,360,2);
  rim.position.set(-97,116,62);scene.add(rim);
  const root=group(scene),housing=group(root);
  const {board,screws:boardScrews,upgrade}=motherboard(root,housing);
  const {base,cover,screws,usb,lan}=chassis(housing,board);
  root.traverse(o=>{
    if(!o.isMesh||o.material.transparent)return;
    o.receiveShadow=true;o.castShadow=true;
  });
  // Port bodies stay on the board when each shield is pulled away.
  const controls=new OrbitControls(camera,canvas);
  controls.enablePan=false;
  controls.zoomSpeed=.86;controls.rotateSpeed=.75;
  camera.position.z=390;controls.update();
  let w,h,step=0,pose=0,dist=400,zoom=1,active=null,frame=0,dirty=false;
  let focus='',showLabels=true,removal=0,demonstration=null;
  const center=vec(),eye=vec(0,0,1),initial=vec(0,0,1);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const sets=[null,screws,null,usb.screws,lan.screws,boardScrews,null,null];
  const tags=[
    [['Fan grille',base,[1,-28,1],1,-1],['USB ports',board,[-46,5,-64],-1,1]],
    [],
    [['DDR4 RAM',upgrade.ram,[-31,10,-8],-1,-1],['M.2 SSD',upgrade.drive,[42,7,-9],1,-1]],
    [['USB side',board,[-19,5,-64],-1,1]],
    [['Ethernet side',board,[20,5,64],1,1]],
    [],
    [['Winbond BIOS',board,[-56,-6.55,22.1],-1,-1,'bios'],['CPU',board,[-8,-7,1],1,1]],
    [['CPU',board,[-8,-7,1],1,-1],['BIOS',board,[-56,-6.55,22.1],-1,-1,'bios']]
  ];
  const detail={
    ram:[-26,10,-8,125,118],ssd:[42,12,-10,125,133],bios:[-49,-5,21,54,52],cpu:[-8,-5,3,89,80]
  };
  // Each path can be scrubbed backwards. Screws turn first, then rise clear of the hole.
  function loosen(items,t){
    items.forEach((o,i)=>{
      const f=ramp(t,.06*i,.82+.06*i),s=o.children[0];
      o.visible=f<.999;
      s.position.y=6*ramp(f,0,.69)+23*ramp(f,.48,1);
      s.rotation.y=i*.78+.22+f*PI*6;
      s.scale.setScalar(1-ramp(f,.74,1));
    });
  }
  function extract(io,p){
    loosen(io.screws,ramp(p,0,.33));
    const t=ramp(p,.3,.63);
    io.panel.position.z=41*t;
    io.panel.position.y=-205*ramp(p,.51,.83);
    io.panel.visible=p<.83;
  }
  function showModule(){
    const {ram,ramPivot,clips,drive,drivePivot,bolt}=upgrade;
    const r=focus==='ram'?removal:0,d=focus==='ssd'?removal:0;
    clips.forEach((o,i)=>o.position.z=(i?1:-1)*2.6*ramp(r,0,.23));
    ramPivot.rotation.z=.58*ramp(r,.21,.58);
    ram.position.x=44+16*ramp(r,.56,1);
    loosen([bolt],ramp(d,0,.4));
    bolt.children[0].scale.multiplyScalar(.82);
    drivePivot.rotation.x=-.46*ramp(d,.4,.75);
    drive.position.z=54+13*ramp(d,.72,1);
  }
  function layout(p){
    showModule();
    const i=Math.min(6,Math.floor(p)),n=p-i,A=shots[i],B=shots[i+1];
    const t=[ramp(n),ramp(n,.55,1),ramp(n),ramp(n,.64,1),ramp(n,.64,1),ramp(n,.52,1),ramp(n)][i];
    root.quaternion.copy(A[0]).slerp(B[0],t);
    const lift=ramp(p,5.28,5.6),slide=ramp(p,5.43,5.79);
    const offset=vec(...(A[3]||[0,0,0])).lerp(vec(...(B[3]||[0,0,0])),t);
    let sw=mix(A[1],B[1],t),sh=mix(A[2],B[2],t);
    const spread=Math.sin(n*PI)**2;
    if(i===1||i===5){
      const rock=Math.sin(ramp(n,.15,.76)*PI);
      root.quaternion.premultiply(new T.Quaternion().setFromAxisAngle(vec(1,0,0),-rock*.65));
      sw+=spread*32;sh+=spread*21;
    }
    if(i===0||i===2||i===3||i===4)sh+=spread*55;
    loosen(screws,ramp(p,1.01,1.38));
    cover.position.set(0,ramp(p,1.32,1.63)*51,-ramp(p,1.53,1.86)*240);
    cover.visible=p<1.86;
    extract(usb,p-3);extract(lan,p-4);
    loosen(boardScrews,ramp(p,5,5.35));
    housing.position.set(0,-lift*48,slide*247);
    housing.visible=p<5.79;
    if(focus){
      const [x,y,z,fw,fh]=detail[focus];
      offset.set(x,y,z);sw=fw;sh=fh;
      if(focus==='ram')root.quaternion.copy(orient(55,31));
      if(focus==='ssd')root.quaternion.copy(orient(60,-26));
    }
    root.position.copy(offset.applyQuaternion(root.quaternion).negate());
    stage.classList.toggle('closeup',!!focus||zoom<.86);
    dist=Math.max(sh,sw*h/w)/(2*Math.tan(camera.fov*rad/2));
    controls.minDistance=focus?Math.min(72,dist*.76):Math.max(128,dist*.44);
    controls.maxDistance=dist*2.2;
    camera.position.copy(eye).multiplyScalar(dist*zoom);
    camera.lookAt(center);camera.updateMatrixWorld();
    stage.style.setProperty('--shadow',String(1-.58*slide));
  }
  function resize(){
    w=stage.clientWidth;h=stage.clientHeight;
    if(!w||!h)return;
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();
    invalidate();
  }
  const svgNS='http://www.w3.org/2000/svg';
  const lines=document.createElementNS(svgNS,'svg');overlay.append(lines);
  const marks=Array.from({length:4},()=>{
    const el=document.createElement('span');el.className='screw-mark';overlay.append(el);return el;
  });
  const edges=['USB','Ethernet'].map(txt=>{
    const el=document.createElement('span');
    el.className='orientation';el.textContent=txt;overlay.append(el);return el;
  });
  const labels=Array.from({length:2},()=>{
    const el=document.createElement('span');el.className='callout';overlay.append(el);
    const dot=document.createElement('span');dot.className='dot';overlay.append(dot);
    const path=document.createElementNS(svgNS,'path');lines.append(path);
    return {el,dot,path};
  });
  function project(obj,pos){
    const v=vec(...pos).applyMatrix4(obj.matrixWorld).project(camera);
    return [(v.x*.5+.5)*w,(-v.y*.5+.5)*h];
  }
  function annotate(){
    overlay.hidden=!showLabels;
    if(!showLabels)return;
    const nearest=Math.min(7,Math.round(pose));
    const distance=Math.abs(pose-nearest);
    const fading=1-ramp(distance,.016,.14);
    const dir=camera.position.clone().normalize().applyQuaternion(root.quaternion.clone().invert());
    const visible=nearest===0?dir.y<-.08:nearest===3?dir.z<-.47:
      nearest===4?dir.z>.47:nearest>5?dir.y<-.25:dir.y>.27;
    edges.forEach((el,j)=>{
      const back=nearest===6;
      const [x,y]=project(board,[0,back?-6:18,j?65:-65]);
      const lower=j!==Number(back);
      const dy=y+(lower?1:-1)*Math.max(17,h*.046);
      el.hidden=!!focus||![2,5,6].includes(nearest)||distance>.14||!visible||
        dy<10||dy>h-11||Math.abs(x-w/2)>w*.1;
      el.style.left=x+'px';el.style.top=dy+'px';el.style.opacity=fading;
    });
    const marked=sets[nearest];
    marks.forEach((el,j)=>{
      const obj=marked?.[j];
      el.hidden=!(obj && visible && obj.visible && distance<.31);
      if(el.hidden)return;
      const [x,y]=project(obj.children[0],[0,1,0]);
      el.style.left=x+'px';el.style.top=y+'px';
      el.style.opacity=pose<nearest?fading:1-ramp(distance,.15,.31);
    });
    labels.forEach(({el,dot,path},j)=>{
      const d=tags[nearest][j];
      const hide=!d || !visible || distance>.14 || (focus && j!==({ram:0,ssd:1,bios:0,cpu:0})[focus]) ||
        (nearest===0 && j===1 && dir.z>-.15);
      if(hide){el.hidden=dot.hidden=true;path.style.display='none';return}
      const [txt,obj,at,sx,sy,type]=d,[x,y]=project(obj,at);
      const off=x<3||x>w-3||y<4||y>h-3;
      el.hidden=dot.hidden=off;path.style.display=off?'none':'';
      if(off)return;
      el.textContent=txt;
      el.classList.toggle('bios',!!type);dot.classList.toggle('bios',!!type);
      const tw=el.offsetWidth,th=el.offsetHeight;
      const vx=Math.min(w*.117,110),vy=Math.min(h*.215,w*.165,146);
      let side=sx;
      if(focus)side=x>w/2?-1:1;
      let px=Math.max(8,Math.min(w-tw-8,x+(side===1?vx:-vx-tw)));
      let py=Math.max(th/2+8,Math.min(h-48,y+sy*vy));
      if(nearest===6&&j===0&&!focus){px=Math.max(6,x-tw*.95);py=Math.max(20,y-h*.193)}
      if(nearest===0&&j===0){py=Math.max(21,y-h*.256)}
      if(nearest===0&&j===1&&w>680){px=Math.max(10,px+34)}
      if(type){
        const size=Math.max(w<550?26:36,Math.min(h,w)*.083/((focus ? .31 : 1)*zoom));
        dot.style.width=dot.style.height=size+'px';
      }else{dot.style.width=dot.style.height=''}
      if(focus==='bios'){px=Math.max(6,Math.min(x-tw-55,w-tw-9));py=h*.22;side=-1}
      let ex=side===1?px:px+tw;
      if(px<=x && x<=px+tw)ex=px+tw*.5;
      const mid=x+Math.sign(ex-x)*Math.min(Math.abs(ex-x)*.62,Math.abs(py-y)*.86);
      el.style.left=px+'px';el.style.top=py+'px';
      dot.style.left=x+'px';dot.style.top=y+'px';
      el.style.opacity=dot.style.opacity=path.style.opacity=fading;
      const skip=type?dot.offsetWidth*.5/Math.max(1,Math.hypot(mid-x,py-y)):0;
      path.setAttribute('d',`M${mix(x,mid,skip)} ${mix(y,py,skip)} L${mid} ${py} H${ex}`);
      path.setAttribute('stroke',type?'#ff6566':'#c7ed9e');
    });
  }
  function draw(t){
    frame=0;
    if(active){
      active.start??=t;
      const f=clamp((t-active.start)/active.ms);
      pose=mix(active.from,step,f);
      eye.copy(active.eye).lerp(initial,ramp(f,0,.55)).normalize();
      zoom=mix(active.zoom,1,ramp(f,0,.55));
      if(f>=1){
        pose=step;active=null;controls.enabled=true;
      }
    }
    if(demonstration){
      demonstration.start??=t;
      const u=clamp((t-demonstration.start)/2050);
      removal=mix(demonstration.from,demonstration.to,u);
      if(u===1)demonstration=null;
    }
    layout(pose);
    renderer.render(scene,camera);
    annotate();
    if(active||demonstration)invalidate();else if(dirty){dirty=false;report('settled')}
  }
  function invalidate(){if(!frame)frame=requestAnimationFrame(draw)}
  controls.addEventListener('change',()=>{
    if(active)return;
    eye.copy(camera.position).normalize();
    zoom=camera.position.length()/dist;
    invalidate();
  });
  controls.addEventListener('start',()=>report('interact'));
  new ResizeObserver(resize).observe(stage);
  resize();
  function go(n,immediate=false){
    step=n;focus='';demonstration=null;removal=0;
    const diff=Math.abs(n-pose);
    const skip=immediate||reduced.matches||diff>1.02;
    if(skip){
      active=null;pose=step;eye.copy(initial);zoom=1;controls.enabled=true;
    }else{
      active={ms:diff<.01?380:[1400,2350,1420,2450,2470,2710,1150][Math.floor(Math.min(n,pose)+.00001)] || 1400,
        from:pose,eye:eye.clone(),zoom};
      controls.enabled=false;
    }
    dirty=true;invalidate();
  }
  return {
    go,
    scale(f){if(!active){zoom=T.MathUtils.clamp(zoom*f,controls.minDistance/dist,2.2);invalidate()}},
    labels(b){showLabels=b;invalidate()},
    focus(key){go(step,true);focus=key;invalidate()},
    remove(out){
      const to=out?1:0;
      if(reduced.matches)removal=to;
      else demonstration={from:removal,to};
      invalidate();
    }
  };
}
