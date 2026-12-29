const $=s=>document.querySelector(s);
const icon=id=>`<svg aria-hidden="true"><use href="#i-${id}"/></svg>`;
const num=i=>String(i+1).padStart(2,'0');
const steps=[
  ['Overview','G31F Mini PC','1744NP-12-4L','chip',
    'Start with the fan grille up and the USB ports facing you. Follow the steps to upgrade RAM or storage, locate the BIOS chip, or renew the CPU thermal paste.'],
  ['Bottom cover','Remove the bottom cover','4 Phillips screws','screw',
    'Shut down, unplug all cables and let the PC cool. Turn it feet up. Remove the four screws marked in blue, then lift the cover slowly. Watch for drive cables.',[['Drive cables','sata']]],
  ['RAM & SSD','Upgrade RAM or SSD','DDR4 SO-DIMM  ·  M.2 2280','chip',
    'With USB at the top and Ethernet at the bottom, the RAM is on the left and the M.2 SSD is on the right. For these upgrades, leave both I/O shields in place.',[['RAM guide','ram'],['SSD guide','ssd']]],
  ['USB shield','Remove the USB shield','4 Phillips screws','screw',
    'Face the two pairs of blue USB ports. Remove the four corner screws and pull the shield straight away from the connectors. Keep the screws together.'],
  ['Ethernet shield','Remove the Ethernet shield','4 Phillips screws','screw',
    'Turn to the row of four Ethernet ports. Remove the four corner screws on this side and slide the shield clear of the jacks.'],
  ['Motherboard','Lift the motherboard','4 Phillips screws','screw',
    'Remove the four board screws in blue. Hold the edges and lift gently. Check the fan lead underneath and unplug it by the connector before turning the board over.',[['Lifting safely','lift']]],
  ['BIOS chip','Find the BIOS chip','Winbond W25Q128  ·  U2','chip',
    'Turn the board over with Ethernet at the top and USB at the bottom. Look for the small eight-pin chip marked in red on the left edge, next to the printed U2 label.',[['Inspect U2','bios'],['Board photo','photo']]],
  ['CPU & paste','Repaste the CPU','Intel Core i3-1215U','chip',
    'The CPU sits inside the silver frame. Clean the old paste from the CPU and its mating surface. Let both dry and apply fresh paste before refitting the board.',[['Repasting','cpu'],['Reassembly','reassemble']]]
];
// Where to go next, by step index.
const onward={6:[['Connect the programmer','../ch341a/']]};
const notes={
  safety:['Before you start',[
    'Shut down the PC, disconnect the power adapter and all cables, and let the chassis cool.',
    'Work on a clean, dry surface. Use a grounded antistatic strap and handle boards by their edges.',
    'Use a Phillips driver that fits snugly. Keep the four screws from each assembly in a separate group.',
    'Look for short drive and fan cables before lifting parts. Stop if anything catches. Check that your board and port layout match this guide.'
  ]],
  sata:['Check for a SATA drive',[
    'An optional 2.5-inch SATA drive can sit above the board. Support it as you lift the cover.',
    'Photograph the routing. Hold the plugs and release the SATA data and power leads before moving the drive aside.',
    'The 3D view shows the board with this optional drive set aside.'
  ]],
  ram:['Replace a memory module',[
    'With power disconnected, move any SATA leads aside. Start with the upper module if it covers the one you need.',
    'Ease both metal clips outward. When the module springs up, slide it out at that angle by the edges.',
    'Line up the notch on the new DDR4 SO-DIMM. Slide it fully into the socket at the same angle, then press down evenly until both clips latch.',
    'Reconnect any drive leads, fit the bottom cover and replace its four screws.'
  ]],
  ssd:['Replace the M.2 SSD',[
    'Back up the data first. Shut down and disconnect power. Move any optional SATA drive and cables aside.',
    'Support the M.2 module and remove the small retaining screw at its lower end, closest to Ethernet. Keep this screw separate.',
    'Lift the free end slightly and slide the drive out of the socket toward Ethernet. Insert a compatible M.2 2280 NVMe drive at the same angle.',
    'Lower it onto the standoff, refit the retaining screw gently, then reconnect any SATA leads and replace the cover.'
  ]],
  lift:['Free the board',[
    'Unplug any optional SATA drive. Leave the M.2 retaining screw and yellow battery in place.',
    'Check that both shields and all four board screws are out. Lift evenly by the edges. Old thermal paste can hold the CPU against the chassis.',
    'Keep the board supported while you check the short fan cable on the reverse. Grip its plug and disconnect it without pulling on the wires. Avoid prying under the board.'
  ]],
  photo:['BIOS location on the board',[
    'Ethernet is at the top and USB at the bottom. The red circle marks U2 on the left edge. The CPU is shown before cleaning.'
  ]],
  cpu:['Renew the thermal paste',[
    'After separating the CPU and cooler, remove the old paste from both surfaces with a lint-free wipe lightly moistened with 90% or stronger isopropyl alcohol.',
    'Let both surfaces dry completely. Keep thermal pads in their original positions. Do not try to remove the soldered CPU.',
    'Following the paste manufacturer’s instructions, cover the previously pasted contact areas with a thin, even layer of nonconductive compound. Keep it off the surrounding board.',
    'Lower the board straight onto the cooler and tighten its screws gradually in a diagonal pattern.'
  ]],
  reassemble:['Put the PC back together',[
    'Renew the CPU paste if you lifted the board off the cooler. Reconnect the fan lead, align the board with its standoffs and seat it without trapping wires.',
    'Fit the four board screws. Align each I/O shield with its ports and refit four screws on each side.',
    'Reconnect any SATA drive. Check that the memory clips are latched and the SSD is secure. Fit the bottom cover with all four screws.',
    'Turn the fan grille up. Reconnect the cables, start the PC and check that the new memory or storage is detected.'
  ]]
};
const pager=$('#steps'), dialog=$('dialog'),stage=$('#stage');
let index=0,viewer,playing=false,timer,labelsOn=true,focused=false;
const file=i=>'./assets/step-'+num(i)+'.webp';
steps.forEach(([name],i)=>{
  const b=document.createElement('button');
  b.innerHTML=`<span>${num(i)}</span><img src="${file(i)}" alt=""><strong>${name}</strong>`;
  b.onclick=()=>{stop();visit(i)};
  b.setAttribute('aria-label',`Step ${i+1}, ${name}`);
  pager.append(b);
});
function openNotes(key){
  stop();
  const [title,lines]=notes[key];
  $('#notes').innerHTML=`<h2 id="dialogTitle">${title}</h2>`+
    (key==='photo'?'<img class="photo" src="./assets/board.webp" alt="U2 circled in red near the left edge of the CPU side of the board">':'')+
    '<ol>'+lines.map(t=>`<li>${t}</li>`).join('')+'</ol>';
  if(viewer&&['ram','ssd','cpu'].includes(key)){
    const demo=document.createElement('button');
    demo.className='demo';
    demo.innerHTML=icon(key==='cpu'?'plus':'play')+(key==='cpu'?'Inspect CPU':'Show removal');
    demo.onclick=()=>{dialog.close();focusOn(key)};
    $('#notes').append(demo);
  }
  dialog.classList.toggle('picture',key==='photo');
  dialog.showModal();
}
function focusOn(part){
  stop();
  if(!viewer){openNotes('photo');return}
  if(focused){visit(index,true);return}
  focused=true;
  viewer.focus(part);
  if(part==='ram'||part==='ssd'){
    const copy=part==='ram'?
      ['Replace the RAM','Ease the two clips outward. Once the upper module tilts up, slide it out by its edges. Match the notch when inserting a module, then press it down until both clips latch.']:
      ['Replace the SSD','Remove the retaining screw. Lift the free end and slide the SSD out at an angle. Fit the new drive at the same angle, then lower it and refit the screw.'];
    $('h1').textContent=copy[0];
    $('#bodyCopy').textContent=copy[1];
    $('#spec').innerHTML=icon('chip')+(part==='ram'?'DDR4 SO-DIMM':'M.2 2280 NVMe');
  }
  if(!labelsOn)toggleLabels();
  $('#actions').replaceChildren();
  if(part==='ram'||part==='ssd'){
    viewer.remove(true);
    let removed=true;
    const reverse=document.createElement('button');
    function caption(){reverse.textContent=(removed?'Refit ':'Remove ')+part.toUpperCase()}
    reverse.onclick=()=>{removed=!removed;viewer.remove(removed);caption()};
    caption();$('#actions').append(reverse);
  }
  const back=document.createElement('button');
  back.textContent='Show board';back.onclick=()=>visit(index,true);
  $('#actions').append(back);
  if(part==='bios'){
    const photo=document.createElement('button');
    photo.textContent='Board photo';photo.onclick=()=>openNotes('photo');
    $('#actions').append(photo);
  }
}
function visit(n,instant=false){
  focused=false;
  index=Math.max(0,Math.min(7,n));
  const [chapter,title,spec,kind,body,buttons=[]]=steps[index];
  $('#ordinal').textContent='STEP '+num(index)+' / 08';
  $('#chapter').textContent=chapter;
  $('h1').textContent=title;
  $('#spec').innerHTML=icon(kind)+spec;
  $('#bodyCopy').textContent=body;
  $('#actions').replaceChildren();
  for(const [name,key] of buttons){
    if(key==='bios'&&document.body.classList.contains('fallback'))continue;
    const b=document.createElement('button');
    b.innerHTML=(key==='bios'?'':icon('info'))+name;
    b.onclick=()=>key==='bios'?focusOn(key):openNotes(key);
    $('#actions').append(b);
  }
  $('#onward').innerHTML=(onward[index]||[]).map(([name,href])=>`<a href="${href}">${name}${icon('next')}</a>`).join('');
  history.replaceState(null,'',index?'#'+(index+1):location.pathname+location.search);
  $('#prev').disabled=index===0;
  $('#next').innerHTML=index===7?'Start over '+icon('reset'):'Next step '+icon('next');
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
  if(index===7){stop();return}
  timer=setTimeout(()=>visit(index+1),Math.max(4700,steps[index][4].length*42));
}
function play(){
  if(playing){stop();return}
  playing=true;autoState();
  visit(index===7?0:index+1);
}
function toggleLabels(){
  labelsOn=!labelsOn;
  $('#labels').innerHTML=icon(labelsOn?'eye':'off');
  $('#labels').setAttribute('aria-pressed',String(labelsOn));
  $('#labels').title=(labelsOn?'Hide':'Show')+' labels (L)';
  viewer?.labels(labelsOn);
}
$('#safety').onclick=()=>openNotes('safety');
$('#close').onclick=()=>dialog.close();
dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
$('#next').onclick=()=>{stop();visit((index+1)%8)};
$('#prev').onclick=()=>{stop();visit(index-1)};
$('#auto').onclick=play;
$('#labels').onclick=toggleLabels;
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
  if(keys[e.key]){e.preventDefault();$('#'+keys[e.key]).click()}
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
    if(event==='settled'){document.body.classList.add('ready');schedule()}
  });
  viewer.go(index,true);
}).catch(e=>{console.error('Could not start 3D viewer',e);fallback()});
