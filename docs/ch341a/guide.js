const $=s=>document.querySelector(s);
const icon=id=>`<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
const num=i=>String(i+1).padStart(2,'0');
// Strip name, title, short spec, icon, instruction, note buttons, meter reading in kilo-ohms.
const steps=[
  ['Overview','CH341A flashing kit','CH341A  ·  REV4 board  ·  SOIC8 clip','chip',
    'This kit reads and writes the BIOS chip while it stays soldered to the board. The steps show which way round each part goes, and how to prove with a multimeter that the clip is touching the chip before you flash.',
    [['Kit photo','kit']]],
  ['Ribbon','Plug the ribbon into the blue board','Red wire  ·  pin 1','chip',
    'The blue SOP16-8-DIP8 REV4 board carries the clip’s ribbon into the programmer. The red wire is pin 1. Push the ribbon plug onto the eight pins on top of the board, with the red wire at the end printed 1 and 8.',
    [['Photo','ribbon']]],
  ['Chip check','Measure the bare chip','Pins 4 and 8  ·  1.45 kΩ','meter',
    'With the PC unplugged, find the Winbond 25Q128JVSQ at U2. The dot in its corner marks pin 1. Set a multimeter to resistance and touch the probes to pin 4 and pin 8, the two corners shown. Wait for the reading to settle. It should stop near 1.45 kΩ.',
    [['Pinout','pinout']],'1.45'],
  ['Clip','Clip onto the chip','Red line to the dot','chip',
    'Squeeze the clip open. Turn it so its red line, on the side with the red wire, is over the dot on the chip. Lower it straight down until the eight contacts sit on the eight legs, then let go. It should grip the chip and stay put.'],
  ['Clip check','Check the clip','Pins 4 and 8  ·  1.4 kΩ','meter',
    'Turn the blue board over. Measure between pin 4 and pin 8 on the underside, the two corner pins shown. About 1.4 kΩ means the clip is touching the chip. If the meter shows an open circuit or a very different value, reseat the clip and measure again.',
    [['Photo','pins']],'1.40'],
  ['Programmer','Seat the board in the CH341A','25XX rows  ·  lever down','chip',
    'Raise the lever. Hold the blue board with the printed 1 toward the lever, at the back of the programmer. Put its pins in the first four rows, nearest the USB plug. This is the 25XX position. Leave the four rows by the lever empty, then push the lever down to lock.',
    [['Photos','seat']]],
  ['Final check','Check at the programmer','Pads 4 and 8  ·  1.4 kΩ','meter',
    'Leave USB unplugged. Measure once more on top of the blue board, between the solder points numbered 4 and 8. About 1.4 kΩ confirms the whole path from the chip to the programmer is connected.',
    [],'1.40'],
  ['Flash','Connect and flash','Read twice  ·  then write','chip',
    'Plug the CH341A into the computer that runs your flashing software. Read the chip twice and check that the two copies match before you write anything. Keep that backup. Then write the new image and let the software verify it.',
    [['Flashing steps','flash'],['If it fails','trouble']]]
];
const last=steps.length-1;
// Where to go next, by step index. This step is used twice: to read the chip, and later to write it.
const onward={7:[['After reading: build your BIOS','../bios-builder/'],['After writing: close the G31F','../teardown/#8'],['Try the menus','../bios-simulator/']]};
const pins=[['1','/CS'],['2','DO (IO1)'],['3','/WP (IO2)'],['4','GND'],['5','DI (IO0)'],['6','CLK'],['7','/HOLD (IO3)'],['8','VCC']];
function pinout(){
  let marks='';
  pins.forEach(([n,name],i)=>{
    const left=i<4,y=left?55+i*40:175-(i-4)*40,measured=n==='4'||n==='8';
    marks+=`<g class="${measured?'measured':''}"><rect x="${left?140:270}" y="${y-10}" width="30" height="20" rx="3"/>`+
      `<text class="pinNumber" x="${left?155:285}" y="${y+4.5}" text-anchor="middle">${n}</text>`+
      `<text x="${left?128:312}" y="${y+5}" text-anchor="${left?'end':'start'}">${name}</text></g>`;
  });
  return `<svg class="pinout" viewBox="0 0 440 230" role="img" aria-label="Top view of the eight-pin chip. Pin 1 is at the dot. Pin 4 is ground and pin 8 is the 3.3 volt supply.">`+
    `<rect class="package" x="170" y="28" width="100" height="174" rx="7"/><circle class="index" cx="188" cy="48" r="6"/>`+
    `<text class="marking" x="220" y="112" text-anchor="middle">winbond</text><text class="marking" x="220" y="130" text-anchor="middle">25Q128JVSQ</text>${marks}</svg>`;
}
const notes={
  safety:{title:'Before you start',lines:[
    'Shut down the PC and unplug its power adapter and every cable. The board must have no power while you measure or flash.',
    'Keep the CH341A unplugged from USB until the last step. A resistance reading is only valid on a circuit with no power.',
    'Work on a clean, dry surface. Use a grounded antistatic strap and handle the boards by their edges.',
    'Check the direction of each part before you push it on. The red wire, the dot on the chip and the printed 1 all mark pin 1.',
    'Save a verified copy of the chip before you write. A bad write can stop the PC from starting, and that copy is how you recover.'
  ]},
  pinout:{title:'Chip pinout',figure:pinout,lines:[
    'Pin 1 is at the dot. The numbers run down that side to 4, then back up the other side from 5 to 8.',
    'Pin 4 is ground and pin 8 is the 3.3 V supply. These are the two pins you measure.',
    'The clip, the ribbon and the blue board keep the same numbers. The red wire is pin 1, and pads 1 to 8 on the blue board are chip pins 1 to 8.'
  ]},
  kit:{title:'The CH341A programmer',photos:[['kit-programmer','CH341A programmer seen from above, with the USB plug at the top and the socket lever at the bottom']],lines:[
    'The USB plug is the front and the socket lever is at the back. The first four socket rows, next to the CH341A chip, are the 25XX position.'
  ]},
  ribbon:{title:'Ribbon plug on the blue board',photos:[['kit-ribbon','Ribbon plug pushed onto the blue board, with the red wire at the end numbered 1 and 8']],lines:[
    'The red wire sits at the end of the plug beside the printed 1 and 8.'
  ]},
  pins:{title:'Pins 4 and 8 under the blue board',photos:[['kit-pins','Underside of the blue board with pins 4 and 8 circled at opposite corners of the two pin rows']],lines:[
    'Measure between the two circled pins. They are at opposite corners of the two pin rows.'
  ]},
  seat:{title:'Board locked in the programmer',photos:[
    ['kit-seated','Blue board in the socket rows nearest the USB plug, seen from above with the lever down'],
    ['kit-seated-side','The same assembly seen from the lever end, with the four rows by the lever empty']],lines:[
    'The blue board sits in the first four rows. The four rows by the lever stay empty.'
  ]},
  flash:{title:'Read, back up, write',lines:[
    'These commands are for flashrom on Linux. Other flashing programs follow the same order: detect, read twice, compare, write, verify.',
    'Detect the chip with <code>flashrom -p ch341a_spi</code>. It should report a Winbond W25Q128.V of 16384 kB.',
    'Read it twice: <code>flashrom -p ch341a_spi -c W25Q128.V -r read1.bin</code>, then the same command with <code>read2.bin</code>.',
    'Compare the copies with <code>sha256sum read1.bin read2.bin</code>. The two sums must be identical and each file must be 16,777,216 bytes. If not, reseat the clip and start again.',
    'Copy the backup somewhere safe before you go on. If you don\'t have a new image yet, make it from these two files with the <a href="../bios-builder/">BIOS Builder</a>, then come back here.',
    'Write the new image: <code>flashrom -p ch341a_spi -c W25Q128.V -w new.bin</code>. flashrom checks the chip afterwards and ends with VERIFIED.',
    'Unplug USB first. Then remove the clip, reassemble the PC and start it.'
  ]},
  trouble:{title:'If something is wrong',lines:[
    'No chip found: unplug USB, check that the red line is on the dot, reseat the clip and repeat the 1.4 kΩ checks.',
    'A reading that is open or far from 1.4 kΩ: a contact is missing. Reseat the clip first, then the ribbon plug, then the blue board in the socket.',
    'The two reads differ: the contact is unreliable. Do not write. Reseat, measure and read again until two reads match.',
    'flashrom says the USB device is busy: on recent Linux kernels the <code>spi-ch341</code> driver can claim the programmer. Blacklist that module, replug and try again.',
    'A write fails or does not verify: leave everything connected and write the image again. If the PC no longer starts, write your saved backup the same way.'
  ]}
};
const pager=$('#steps'),dialog=$('dialog'),stage=$('#stage');
let index=0,viewer,playing=false,timer,labelsOn=true;
const asset=name=>'./assets/'+name+'.webp';
const file=i=>asset('step-'+num(i));
steps.forEach(([name],i)=>{
  const b=document.createElement('button');
  b.innerHTML=`<span>${num(i)}</span><img src="${file(i)}" alt=""><strong>${name}</strong>`;
  b.onclick=()=>{stop();visit(i)};
  b.setAttribute('aria-label',`Step ${i+1}, ${name}`);
  pager.append(b);
});
function openNotes(key){
  stop();
  const {title,lines,photos=[],figure}=notes[key];
  $('#notes').innerHTML=`<h2 id="dialogTitle">${title}</h2>`+(figure?figure():'')+
    (photos.length?`<div class="photos${photos.length>1?' pair':''}">`+
      photos.map(([name,alt])=>`<img class="photo" src="${asset(name)}" alt="${alt}">`).join('')+'</div>':'')+
    '<ol>'+lines.map(t=>`<li>${t}</li>`).join('')+'</ol>';
  dialog.classList.toggle('picture',photos.length>0);
  dialog.showModal();
}
function visit(n,instant=false){
  index=Math.max(0,Math.min(last,n));
  const [chapter,title,spec,kind,body,buttons=[],reading]=steps[index];
  $('#ordinal').textContent='STEP '+num(index)+' / '+num(last);
  $('#chapter').textContent=chapter;
  $('h1').textContent=title;
  $('#spec').innerHTML=icon(kind)+spec;
  $('#bodyCopy').textContent=body;
  // The viewer shows OL on this display until the probes touch down.
  $('#meter').innerHTML=reading?
    `<div class="lcd" aria-hidden="true"><span class="lcdMode">Ω</span><span class="lcdValue">${reading}</span><span class="lcdUnit">kΩ</span></div><span class="lcdNote">Multimeter on<br>resistance</span>`:'';
  $('#actions').replaceChildren();
  for(const [name,key] of buttons){
    const b=document.createElement('button');
    b.innerHTML=icon('info')+name;
    b.onclick=()=>openNotes(key);
    $('#actions').append(b);
  }
  $('#onward').innerHTML=(onward[index]||[]).map(([name,href])=>`<a href="${href}">${name}${icon('next')}</a>`).join('');
  history.replaceState(null,'',index?'#'+(index+1):location.pathname+location.search);
  $('#prev').disabled=index===0;
  $('#next').innerHTML=index===last?'Start over '+icon('reset'):'Next step '+icon('next');
  $('.still').src=file(index);
  $('.still').alt=title;
  [...pager.children].forEach((b,i)=>b.setAttribute('aria-current',i===index?'step':'false'));
  centerStep();
  if(viewer)viewer.go(index,instant);else schedule();
}
function centerStep(){
  const selected=pager.children[index];
  pager.scrollLeft=selected.offsetLeft-pager.offsetLeft-(pager.clientWidth-selected.offsetWidth)/2;
}
new ResizeObserver(centerStep).observe(pager);
function autoState(){
  $('#auto').innerHTML=icon(playing?'pause':'play')+(playing?'Pause':'Play guide');
  $('#auto').setAttribute('aria-pressed',String(playing));
}
function stop(){playing=false;clearTimeout(timer);autoState()}
function schedule(){
  clearTimeout(timer);
  if(!playing)return;
  if(index===last){stop();return}
  timer=setTimeout(()=>visit(index+1),Math.max(4700,steps[index][4].length*42));
}
function play(){
  if(playing){stop();return}
  playing=true;autoState();
  visit(index===last?0:index+1);
}
function toggleLabels(){
  labelsOn=!labelsOn;
  $('#labels').innerHTML=icon(labelsOn?'eye':'off');
  $('#labels').setAttribute('aria-pressed',String(labelsOn));
  $('#labels').title=(labelsOn?'Hide':'Show')+' labels (L)';
  viewer?.labels(labelsOn);
}
$('#safety').onclick=()=>openNotes('safety');
$('#pinout').onclick=()=>openNotes('pinout');
$('#close').onclick=()=>dialog.close();
dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
$('#next').onclick=()=>{stop();visit((index+1)%steps.length)};
$('#prev').onclick=()=>{stop();visit(index-1)};
$('#auto').onclick=play;
$('#labels').onclick=toggleLabels;
$('#replay').onclick=()=>{stop();viewer?.replay()};
$('#reset').onclick=()=>{stop();visit(index,true)};
$('#more').onclick=()=>{stop();viewer?.scale(.8)};
$('#less').onclick=()=>{stop();viewer?.scale(1.25)};
$('#full').hidden=!document.fullscreenEnabled;
$('#full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
document.addEventListener('fullscreenchange',()=>{
  $('#full').innerHTML=icon(document.fullscreenElement?'collapse':'expand');
  $('#full').title=document.fullscreenElement?'Exit full screen':'Full screen';
  $('#full').setAttribute('aria-label',$('#full').title);
});
document.addEventListener('keydown',e=>{
  if(dialog.open||e.metaKey||e.ctrlKey||e.altKey)return;
  const keys={ArrowRight:'next',ArrowLeft:'prev',r:'reset',l:'labels','+':'more','=':'more','-':'less'};
  if(keys[e.key]){e.preventDefault();$('#'+keys[e.key])?.click()}
  if(e.key===' ' && e.target.tagName!=='BUTTON'){e.preventDefault();play()}
});
// Other pages link straight to a step, eg. #8.
const linked=()=>Math.max(0,(parseInt(location.hash.slice(1),10)||1)-1);
addEventListener('hashchange',()=>{stop();visit(linked())});
visit(linked());autoState();
function fallback(){
  stop();viewer=null;
  document.body.classList.remove('ready');
  document.body.classList.add('fallback');
  $('.tools').innerHTML='<span>Still images · 3D unavailable</span>';
  visit(index,true);
}
$('canvas').addEventListener('webglcontextlost',fallback);
import('./viewer.js').then(({createViewer})=>{
  viewer=createViewer(stage,event=>{
    if(event==='interact')stop();
    if(event==='ready')document.body.classList.add('ready');
    if(event==='settled')schedule();
  });
  viewer.go(index,true);
}).catch(e=>{console.error('Could not start 3D viewer',e);fallback()});
