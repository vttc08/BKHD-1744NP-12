import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { group,PI } from './parts.js';
import { kit,pad,leg } from './hardware.js';

const V=(...p)=>new T.Vector3(...p),up=V(0,1,0);
const rad=PI/180;
const clamp=n=>Math.max(0,Math.min(1,n));
const ramp=(t,a=0,b=1)=>{const k=clamp((t-a)/(b-a));return k*k*(3-2*k)};
const stages=[
  // pitch, yaw, horizontal span, vertical span, target, motion (ms)
  [47,26,137,102,[0,9,-2],1150],
  [54,203,52,38,[0,3,0],2050],
  [65,-14,24,19,[0,1,0],1860],
  [34,48,44,36,[0,9,0],2520],
  [-62,88,41,34,[0,-2.8,0],1940],
  [58,13,82,88,[0,7,-.5],3450],
  [53,-22,44,31,[0,16,0],1810],
  [39,24,143,108,[0,19,0],1200]
];

function studio(canvas){
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance'});
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(27,1,.2,900);
  const env=new RoomEnvironment(),pmrem=new T.PMREMGenerator(renderer);
  scene.environment=pmrem.fromScene(env,.025).texture;scene.environmentIntensity=.58;
  env.dispose();pmrem.dispose();
  const light=(color,intensity,x,y,z)=>{
    const l=new T.DirectionalLight(color,intensity);
    l.position.set(x,y,z);scene.add(l);return l;
  };
  const key=light(0xfff5e8,2.39,-85,146,114);
  light(0xcbe1ff,2.18,96,36,-108);
  light(0xe8eaff,.47,40,-63,90);
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.08;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
  key.castShadow=true;key.shadow.mapSize.set(1536,1536);
  Object.assign(key.shadow.camera,{near:20,far:406,left:-84,right:84,top:84,bottom:-84});
  key.shadow.normalBias=.046;key.shadow.bias=-.00011;
  return {scene,renderer,camera};
}
export function createViewer(stage,notify){
  const canvas=stage.querySelector('canvas'),overlay=stage.querySelector('.overlay');
  const {scene,camera,renderer}=studio(canvas),root=group(scene);
  const {body,hinge,slots,board,idc,clip,jaws,chip,probes,route,bundle}=kit(root);
  root.traverse(o=>{if(o.isMesh&&!o.material.transparent){o.castShadow=o.receiveShadow=true}});
  const controls=new OrbitControls(camera,canvas);
  controls.enablePan=true;controls.rotateSpeed=.82;controls.zoomSpeed=.82;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let width,height,step=0,progress=1,raf,labels=true,animation=null;
  let isReady=false,pending=false;
  const tags=[];
  function tag(name,obj,at,sx,sy,color='lime'){
    tags.push({name,obj,at,sx,sy,color});
  }
  function pose(t){
    tags.length=0;
    const [pitch,yaw,,,target]=stages[step];
    root.rotation.set((pitch+(step===0?(1-ramp(t))*-10:0))*rad,(yaw+(step===0?(1-ramp(t))*-19:0))*rad,0,'XYZ');
    root.position.copy(V(...target).applyQuaternion(root.quaternion).negate());
    body.position.set(0,0,0);
    board.position.set(0,0,0);
    idc.position.y=1.67;
    clip.position.set(0,0,0);clip.rotation.set(0,0,0);
    chip.position.set(0,0,0);
    hinge.rotation.x=0;slots.visible=false;
    jaws.forEach(j=>j.rotation.z=0);
    body.visible=[0,5,6,7].includes(step);
    board.visible=![2,3].includes(step);
    chip.visible=[2,3,7].includes(step);
    clip.visible=[0,3,7].includes(step);
    bundle.visible=step!==2;
    probes.forEach(o=>o.visible=[2,4,6].includes(step));

    if(step===0||step===7){
      const showChip=step===7;
      body.position.set(21,0,9);board.position.set(21,14.21,9);
      if(!showChip){
        clip.position.set(-22,9,36);
        clip.rotation.set(-PI/2,.15,0,'YXZ');clip.rotateY(PI);
        const tail=V(0,48,0).applyQuaternion(clip.quaternion).add(clip.position);
        route([[18.05,24.08,9],[6,24.1,9],[-5,23,6],[-11,20,-4],[-18,15,-17],
          [-29,12,-23],[tail.x-1,9.7,tail.z-6],tail.toArray()],
          f=>V(0,Math.sin(PI*f*.5),Math.cos(PI*f*.5)));
        tag('SOIC8 clip',clip,[0,15,4],-1,-1);
        tag('CH341A',body,[.7,2.1,-20],1,-1);
        tag('REV4 adapter',board,[11,0,0],1,1);
      }else{
        chip.position.set(-30,0,8);clip.position.copy(chip.position);
        route([[18,24.08,9],[7,24.08,9],[-4,29,8],[-11,48,8],[-20,58,8],[-29,55,8],[-30,48,8]],f=>V(0,Math.sin(f*PI),Math.cos(f*PI)));
        tag('U2',chip,[-3.8,.63,-2],-1,-1,'red');
        tag('Host USB',body,[0,4,-51],1,-1);
      }
    }else if(step===3){
      const lift=1-ramp(t,.22,.72);
      clip.position.y=7.35*lift;
      const squeeze=ramp(t,.08,.23)-ramp(t,.72,.93);
      jaws[0].rotation.z=-.081*squeeze;jaws[1].rotation.z=.081*squeeze;
      const y=48+clip.position.y;
      route([[0,y,0],[0,y+11,0],[-5,y+26,-1],[-32,y+30,6],[-61,y+9,11]],()=>V(0,0,-1));
      tag(lift>.4?'Red line':'Red line over the dot',jaws[0],[-5.09,-9.81,-1.88],-1,-1,'red');
      if(lift>.4)tag('Pin 1 dot',chip,[-1.91,2.18,-1.91],1,1,'red');
    }else if(step!==2){
      if(step===1){
        idc.position.y+=10.83*(1-ramp(t,.17,.86));
        tag('Red wire',idc,[-3.48,8.2,4.2],1,-1,'red');
        tag('Pin 1',board,[5.36,.21,3.81],-1,1);
      }
      if(step===5||step===6)board.position.y=14.21;
      if(step===5){
        const inserted=ramp(t,.22,.66);
        board.position.y+=22*(1-inserted);
        hinge.rotation.x=-1.48*(1-ramp(t,.72,.99));
        slots.visible=inserted<.82;
        tag('Pin 1',board,[5.34,.25,3.81],1,-1,'red');
        tag(inserted<.85?'25XX rows':'24XX empty',body,[-3.81,10.86,inserted<.85?-1.27:9],-1,1);
        tag(t<.72?'Lever up':'Locked',hinge,[0,0,16.2],1,t<.72?1:-1);
      }
      const y=board.position.y+idc.position.y+8.2;
      route([[-3,y,0],[-12,y,0],[-21,y+1.25,-1],[-34,y+2.1,-6],[-49,y-2,-4],[-80,y+2,8]],()=>V(0,0,1));
    }
    if(probes[0].visible){
      for(const [i,n] of [[0,4],[1,8]]){
        const probe=probes[i],s=i?1:-1;
        const [x,,z]=step===2?leg(n):pad(n);
        const y=step===2?.31:step===4?-8.86:.4;
        const obj=step===2?chip:board;
        const dir=step===2?V(s*1.72,1,s*-.34):step===4?V(-s*.34,-1,-s*1.53):V(-s*1.4,1,s*.17);
        const point=V(x,y,z);
        probe.position.copy(point).add(obj.position).addScaledVector(dir,4*(1-ramp(t,.14,.81)));
        probe.quaternion.setFromUnitVectors(up,dir.normalize());
        tag(n===4?'4  ·  GND':'8  ·  VCC',obj,point.toArray(),step===6?-s:s,s,i?'red':'ground');
      }
      if(step===2)tag('Pin 1',chip,[-1.91,2.19,-1.91],-1,-1);
    }
  }
  const entries=Array.from({length:3},()=>{
    const callout=document.createElement('span'),dot=document.createElement('span'),leader=document.createElement('div');
    callout.className='callout';dot.className='dot';leader.className='leader';
    overlay.append(leader,dot,callout);return {callout,dot,leader};
  });
  function annotate(){
    overlay.hidden=!labels;if(!labels)return;
    entries.forEach(({callout,dot,leader},i)=>{
      const d=tags[i];
      let x,y;
      if(d){
        const v=V(...d.at).applyMatrix4(d.obj.matrixWorld).project(camera);
        x=(v.x*.5+.5)*width;y=(-v.y*.5+.5)*height;
      }
      const hidden=!d||x<0||x>=width||y<=0||y>=height;
      callout.hidden=dot.hidden=leader.hidden=hidden;if(hidden)return;
      callout.textContent=d.name;
      const col={red:'#ff6476',lime:'#bcf781',ground:'#c4ddff'}[d.color];
      dot.style.setProperty('--accent',col);
      dot.classList.toggle('probeDot',step===2||step===4||step===6);
      callout.style.borderColor=col+'77';
      dot.style.left=x+'px';dot.style.top=y+'px';
      const tw=callout.offsetWidth,th=callout.offsetHeight;
      const dx=Math.min(width*.145,138),dy=Math.min(height*.18,112);
      let left=Math.min(width-tw-7,Math.max(7,x+(d.sx<0?-tw-dx:dx)));
      let top=Math.min(height-th/2-7,Math.max(th/2+7,y+d.sy*dy));
      if(step===5&&i===0)top=Math.max(18,y-dy*.61);
      if(step===4&&i===0)top=Math.max(18,y+dy*.85);
      const ex=left+(d.sx<0?tw:0),ey=top;
      leader.style.cssText='left:'+x+'px;top:'+y+'px;width:'+Math.hypot(ey-y,ex-x)+'px;transform:rotate('+Math.atan2(ey-y,ex-x)+'rad);background:'+col;
      callout.style.left=left+'px';callout.style.top=top+'px';
    });
  }
  function recenter(){
    if(!width||!height)return;
    const [, ,spanW,spanH]=stages[step];
    const d=Math.max(spanH,spanW*height/width)/(2*Math.tan(camera.fov*rad/2));
    controls.minDistance=d*.23;controls.maxDistance=Math.min(d*3.2,700);
    camera.position.set(0,0,d);controls.target.set(0,0,0);controls.update();
  }
  function draw(time){
    raf=0;
    if(animation){
      animation.start??=time;
      const f=clamp((time-animation.start)/animation.ms);
      progress=animation.from*(1-f)+animation.to*f;
      if(f===1)animation=null;
    }
    pose(progress);renderer.render(scene,camera);annotate();
    stage.dataset.pose=animation?'moving':progress===1?'done':'open';
    const lcd=document.querySelector('.lcdValue');
    if(lcd)lcd.textContent=progress<.81?'OL':step===2?'1.45':'1.40';
    if(!isReady){isReady=true;notify('ready')}
    if(animation)invalidate();
    else if(pending){pending=false;notify('settled')}
  }
  function invalidate(){if(!raf)raf=requestAnimationFrame(draw)}
  function resize(){
    width=stage.clientWidth;height=stage.clientHeight;if(!width||!height)return;
    renderer.setPixelRatio(Math.min(2,devicePixelRatio));
    renderer.setSize(width,height,false);
    camera.aspect=width/height;camera.updateProjectionMatrix();
    recenter();invalidate();
  }
  new ResizeObserver(resize).observe(stage);
  controls.addEventListener('change',invalidate);
  controls.addEventListener('start',()=>notify('interact'));
  resize();
  function go(i,immediate=false){
    step=i;recenter();
    const skip=immediate||reduced.matches;
    progress=skip?1:0;animation=skip?null:{from:0,to:1,ms:stages[step][5]};
    pending=true;invalidate();
  }
  return {
    go,reset(){recenter();invalidate()},
    labels(b){labels=b;invalidate()},
    scale(factor){
      const dir=camera.position.clone().sub(controls.target);
      dir.setLength(T.MathUtils.clamp(dir.length()*factor,controls.minDistance,controls.maxDistance));
      camera.position.copy(dir).add(controls.target);controls.update();invalidate();
    },
    // Run the current step's motion again without moving the camera.
    replay(){
      if(reduced.matches)return;
      progress=0;animation={from:0,to:1,ms:stages[step][5]};
      invalidate();
    }
  };
}
