'use strict';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{
  const e=document.createElement(tag);
  if(text!=null) e.textContent=text;
  if(cls) e.className=cls;
  return e;
};
const icon=name=>{
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use=document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href','#'+name);svg.append(use);return svg;
};
function button(text,click,cls){
  const b=el('button',text,cls); b.onclick=click;return b;
}
const profiles=Object.values(window.firmware).map(data=>new Setup(data));
let bios=profiles[0], locked=false, tab=0, trail=[], chosen, items=[], buttons=[], modal, picker;
let hideTimer, isOff=false;
const keyList=[
  ['← →','Select Screen','ArrowRight'],['↑ ↓','Select Item','ArrowDown'],
  ['Enter','Select','Enter'],['+/-','Change Opt.','+'],
  ['F1','General Help','F1'],['F2','Previous Values','F2'],
  ['F9','Optimized Defaults','F9'],['F10','Save & Exit','F10'],['ESC','Exit','Escape']
];
const scrollBox=$('scroll'),screenBox=$('screen');
const currentForm=()=>trail.at(-1)?.to??bios.tabs[tab].to;
const wrap=(index,n)=>(index%n+n)%n;
const editable=r=>r && (r.key || r.kind==='link' || r.kind==='action') && !bios.disabled(r,locked);
const focusScreen=()=>screenBox.focus({preventScroll:true});
function message(text){
  clearTimeout(hideTimer);$('osd').textContent=text;$('osd').hidden=false;
  hideTimer=setTimeout(()=>$('osd').hidden=true,2300);
}
const toSeconds=t=>t.split(':').reduce((n,v)=>n*60+Number(v),0);
function clockReading(delta){
  const t=wrap(toSeconds(localClock().time)+delta,86400);
  return [Math.floor(t/3600),Math.floor(t/60)%60,t%60].map(datePart).join(':');
}
function display(r,value=bios.value(r.key)){
  if(r.kind==='time')return clockReading(value);
  if(r.kind==='info')return typeof r.value==='function'?r.value(locked):r.value;
  if(r.kind==='choice') return r.options.find(([v])=>v===value)?.[1]??String(value);
  if(r.kind==='number'&&r.hex)return '0x'+value.toString(16).toUpperCase();
  if(r.kind==='date'){
    const [y,m,d]=value.split('-');
    const day=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(y,m-1,d).getDay()];
    return day+' '+m+'/'+d+'/'+y;
  }
  return String(value|| (value===0?'0':' '));
}
function ensureVisible(elem,container,center=false){
  const rect=elem.getBoundingClientRect(), box=container.getBoundingClientRect();
  if(center)container.scrollTop+=rect.top-box.top-(box.height-rect.height)/2;
  else if(rect.top<box.top)container.scrollTop+=rect.top-box.top;
  else if(rect.bottom>box.bottom)container.scrollTop+=rect.bottom-box.bottom;
}
function updateHelp(){
  const help=$('help');
  help.replaceChildren();
  if(chosen){
    help.textContent=chosen.help||(chosen.kind==='link'?'View '+chosen.label+'.':'Configure '+chosen.label+'.');
    if(chosen.kind==='number') {
      const [min,max,step]=chosen.range;
      help.append(el('small','Range '+display(chosen,min)+' - '+display(chosen,max)+'   Step '+step));
    }
    if(chosen.key&&bios.changed(chosen.key))
      help.append(el('small','* Previous value  '+display(chosen,bios.previous(chosen.key))));
    if(!locked&&(chosen.unlocked||[...trail,chosen].some(r=>r.guards?.some(i=>bios.data.rules[i][1]))))
      help.append(el('small',bios.all?'[ All settings ]':'[ Unlocked menu ]'));
  }else{
    help.textContent='Use the arrow keys to scroll. Press ESC to return.';
  }
  help.parentElement.scrollTop=0;
  $('keys').lastChild.lastChild.textContent=trail.length?'Back':'Exit';
}
function select(r,scroll=true,center=false){
  if(!items.includes(r)) return;
  chosen=r;
  buttons.forEach((b,i)=>{
    b.classList.toggle('chosen',items[i]===chosen);
    b.tabIndex=items[i]===chosen?0:-1;
  });
  const btn=buttons[items.indexOf(r)];
  if(btn && scroll)ensureVisible(btn,scrollBox,center);
  updateHelp();
}
function render(focusRow,keepScroll=false){
  const prev=keepScroll?scrollBox.scrollTop:0;
  const tabs=$('tabs');tabs.replaceChildren();
  bios.tabs.forEach(({label},i)=>{
    const b=button(label,()=>goTab(i));b.setAttribute('aria-current',i===tab);tabs.append(b);
  });
  const crumb=$('crumbs');crumb.hidden=!trail.length;
  crumb.replaceChildren();
  if(trail.length) {
    const back=button('◄ Back',()=>backPage());back.title='Previous menu (Esc)';
    const trailText=trail.map(l=>l.label).join(' / ');
    const name=el('span',trail.at(-1).label);name.title=trailText;
    crumb.append(back,name);
  }
  $('version').textContent='Version 2.22.1288 Copyright (C) '+(bios.id==='R004'?'2023':'2024')+' AMI';
  $('build').querySelector('b').textContent=bios.id;
  $('mode').classList.toggle('stock',locked);
  $('mode').querySelector('use').setAttribute('href',locked?'#lock':'#unlock');
  $('mode').querySelector('b').textContent=locked?'Stock':bios.all?'All settings':'Unlocked';
  const rows=$('rows');rows.replaceChildren(); items=[];buttons=[];
  let content=bios.rows(currentForm(),locked);
  if(trail.length && content[0]?.kind==='heading' && content[0].label===trail.at(-1).label){
    content=content.slice(1);if(content[0]?.kind==='space')content=content.slice(1);
  }
  if(!content.some(r=>r.kind!=='space'&&r.kind!=='heading'))content=[heading('No available settings for this configuration.')];
  for(const r of content){
    const canEdit=editable(r),pair=!!r.key||!!r.value;
    let node;
    if(canEdit) {
      node=button(null,()=>{select(r,false);activate(r);});
      node.onfocus=()=>select(r,false);
      items.push(r);buttons.push(node);
    } else node=el('div');
    if(r.id!=null)node.dataset.qid=r.id;
    node.className='row '+r.kind+(pair?' pair':'');
    if(!canEdit&&(r.key||r.kind==='link'))node.classList.add('disabled');
    if(r.key&&bios.changed(r.key))node.classList.add('changed');
    node.append(el('span',r.label));
    if(pair){
      const value=display(r);
      const val=el('span',r.kind==='info'?value:'['+value+']');
      if(r.kind==='time') val.id='clock';
      node.append(val);
    }
    rows.append(node);
  }
  updateRail();
  const n=bios.changes().length;
  $('review').classList.toggle('dirty',!!n);
  $('review').lastChild.textContent=(n||'No')+' pending change'+(n===1?'':'s');
  scrollBox.scrollTop=prev;
  chosen=undefined;
  if(items.length){
    select(items.includes(focusRow)?focusRow:items[0],false);
    const b=buttons[items.indexOf(chosen)];
    if(focusRow||b.getBoundingClientRect().bottom>scrollBox.getBoundingClientRect().bottom)ensureVisible(b,scrollBox);
  }else updateHelp();
}

function goTab(i){
  $('osd').hidden=true;
  tab=wrap(i,bios.tabs.length);trail=[];render();focusScreen();
}
function backPage(){
  if(!trail.length)return action('Discard Changes and Exit');
  const previous=trail.pop();
  render(previous);focusScreen();
}
function change(r,val){
  bios.set(r.key,val);
  if(modal)closeDialog();
  render(r,true);focusScreen();
}
function cycle(r,direction){
  if(!r)return;
  const v=bios.value(r.key);
  if(r.kind==='choice'){
    const opts=bios.options(r,locked);
    const pos=opts.findIndex(([n])=>n===v);
    change(r,opts[wrap(pos+direction,opts.length)][0]);
  }else if(r.kind==='number'){
    const [min,max,step]=r.range;
    change(r,Math.min(max,Math.max(min,v+direction*step)));
  }else if(r.kind==='time'||r.kind==='date') edit(r);
}
function activate(r){
  if(!editable(r))return;
  switch(r.kind){
    case 'link':trail.push(r);render();focusScreen();break;
    case 'action':action(r.label);break;
    case 'choice':choose(r);break;
    default:edit(r);
  }
}
function updateRail(){
  const total=scrollBox.scrollHeight, height=scrollBox.clientHeight;
  $('rail').hidden=total<=height+1;
  if($('rail').hidden)return;
  const ratio=Math.min(1,Math.max(height/total,12/$('track').clientHeight));
  $('thumb').style.height=(ratio*100)+'%';
  $('thumb').style.top=((1-ratio)*100*scrollBox.scrollTop/(total-height))+'%';
}
scrollBox.addEventListener('scroll',updateRail);
new ResizeObserver(updateRail).observe($('rows'));
new ResizeObserver(updateRail).observe(scrollBox);
$('up').onclick=() => scrollBox.scrollBy(0,-scrollBox.clientHeight*.8);
$('downPage').onclick=()=>scrollBox.scrollBy(0,scrollBox.clientHeight*.8);
const track=$('track');
track.onpointerdown=e=>{
  if(e.button!==0)return;
  e.preventDefault();
  const thumb=$('thumb').getBoundingClientRect();
  const bounds=track.getBoundingClientRect();
  const offset=e.target===$('thumb')?e.clientY-thumb.top:thumb.height/2;
  track.setPointerCapture(e.pointerId);
  track.onpointermove=ev=>{
    const ratio=(ev.clientY-bounds.top-offset)/Math.max(1,bounds.height-thumb.height);
    scrollBox.scrollTop=ratio*(scrollBox.scrollHeight-scrollBox.clientHeight);
  };
  track.onlostpointercapture=()=>track.onpointermove=null;
  track.onpointermove(e);
};
function move(key) {
  const dir=['ArrowUp','PageUp','Home'].includes(key)?-1:1;
  const index=items.indexOf(chosen);
  if(!items.length){
    if(key==='Home'||key==='End'){scrollBox.scrollTop=key==='Home'?0:scrollBox.scrollHeight;return;}
    scrollBox.scrollBy({top:dir*(key.startsWith('Arrow')?30:scrollBox.clientHeight)});return;
  }
  let next=wrap(index+dir,items.length);
  if(key.startsWith('Page'))next=Math.min(items.length-1,Math.max(0,index+dir*Math.max(1,Math.floor(scrollBox.clientHeight/buttons[index].offsetHeight)-1)));
  if(key==='Home'||key==='End')next=dir===1?items.length-1:0;
  select(items[next]);
  if(next===0)scrollBox.scrollTop=0;
  if(next===items.length-1&&next>0)scrollBox.scrollTop=scrollBox.scrollHeight;
}
function openDialog(title,wide=false) {
  closePicker();
  $('osd').hidden=true;
  const box=$('dialog'),body=el('div',null,'dialogBody'+(wide?' wide':''));
  const h=el('h2',title);h.id='dialog-title';
  const x=button(null,closeDialog,'close');x.setAttribute('aria-label','Close');x.append(icon('close'));
  box.replaceChildren(h,x,body);
  $('overlay').hidden=false;
  modal={body,box,keys:null};
  box.focus({preventScroll:true});
  return body;
}
function closeDialog(){
  modal=null;$('overlay').hidden=true;$('dialog').replaceChildren();focusScreen();
}
function actionBar(actions,initial=0){
  const bar=el('div',null,'actions');
  const selectAction=i=>{
    initial=wrap(i,actions.length);
    [...bar.children].forEach((b,n)=>b.classList.toggle('active',initial===n));
  };
  actions.forEach(([label,fn],i)=>{
    const b=button('['+label+']',fn);
    b.onfocus=()=>selectAction(i);bar.append(b);
  });
  modal.box.append(bar);
  selectAction(initial);
  modal.keys=k=>{
    if(k==='Enter')actions[initial][1]();
    else if(k==='ArrowRight'||k==='ArrowLeft')selectAction(initial+(k==='ArrowRight'?1:-1));
    else if(k==='ArrowDown'||k==='ArrowUp')modal.body.scrollBy({top:k==='ArrowDown'?42:-42});
    else return false;
    return true;
  };
}
function confirmAction(title,prompt,fn){
  openDialog(title).append(el('p',prompt));
  actionBar([['Yes',()=>{closeDialog();fn();}],['No',closeDialog]]);
}
function notice(title,text) {
  openDialog(title).append(el('p',text));actionBar([['OK',closeDialog]]);
}
function listControl(box,index=0) {
  const list=[...box.children];
  function highlight(i){
    index=wrap(i,list.length);
    list.forEach((b,n)=>b.classList.toggle('active',n===index));
    if(list.length)ensureVisible(list[index],box);
  }
  list.forEach((b,i)=>{b.onfocus=()=>highlight(i);});
  if(list.length)highlight(Math.max(0,index));
  return k=>{
    if(!list.length)return false;
    if(k==='Enter')list[index].click();
    else if(k==='ArrowUp'||k==='ArrowDown')highlight(index+(k==='ArrowUp'?-1:1));
    else if(k==='PageDown'||k==='PageUp')highlight(Math.max(0,Math.min(list.length-1,index+(k==='PageDown'?7:-7))));
    else if(k==='Home'||k==='End')highlight(k==='Home'?0:list.length-1);
    else return false;
    return true;
  };
}
function choose(r){
  const body=openDialog(r.label);
  const opts=bios.options(r,locked);
  const index=opts.findIndex(([v])=>v===bios.value(r.key));
  body.classList.add('options');
  opts.forEach(([v,label],i)=>{
    const b=button(label,()=>change(r,v));
    b.prepend(el('span',i===index?'►':''));
    body.append(b);
  });
  modal.keys=listControl(body,index);
}
function edit(r,first){
  const body=openDialog(r.label),input=el('input'),error=el('div',null,'error');
  const v=bios.value(r.key);
  input.setAttribute('aria-label',r.label);input.autocomplete='off';
  if(r.kind==='number'){
    const [min,max,step]=r.range;
    body.append(el('p','Range '+display(r,min)+' to '+display(r,max)+'   Step '+step));
    input.inputMode=r.hex?'text':'numeric';
    input.value=first??display(r);
  }else{
    input.value=v;
    if(r.kind==='date'){
      input.type='date';input.min='1998-01-01';input.max='2099-12-31';
    } else if(r.kind==='time'){
      input.type='time';input.step=1;input.value=display(r);
    } else input.maxLength=r.range[1];
  }
  body.append(input,error);input.required=true;
  function submit(){
    let value=input.value.trim();
    if(r.kind==='number'){
      const n=Number(value);
      if(!/^(?:-?\d+|0x[\da-f]+)$/i.test(value)||!Number.isSafeInteger(n)||n<r.range[0]||n>r.range[1]){
        error.textContent='Enter an integer in the allowed range.';input.focus();return;
      }
      value=n;
    }else if(!input.checkValidity()||r.kind==='string'&&value.length<r.range[0]){
      error.textContent=r.kind==='string'?'Enter at least '+r.range[0]+' characters.':'Please enter a valid '+r.kind+'.';input.focus();return;
    }
    if(r.kind==='time'){
      if(value.length===5)value+=':00';
      value=toSeconds(value)-toSeconds(localClock().time);
    }
    change(r,value);
  }
  actionBar([['OK',submit],['Cancel',closeDialog]]);
  input.focus();
  if(!first && (r.kind==='number'||r.kind==='string'))input.select();
  const keys=modal.keys;
  modal.keys=k=>{
    if(document.activeElement!==input)return keys(k);
    if(k==='Enter'){submit();return true;}
    if(r.kind==='number'&&['ArrowUp','ArrowDown'].includes(k)){
      const [min,max,step]=r.range;
      input.value=display(r,Math.min(max,Math.max(min,(Number(input.value)||0)+(k==='ArrowUp'?step:-step))));
      return true;
    }
    return false;
  };
}

function turnOff(){
  isOff=true;$('off').hidden=false;
  $('powerButton').title='Enter Setup';$('powerButton').setAttribute('aria-label','Enter Setup');
  $('resume').focus({preventScroll:true});
}
function resume(){
  isOff=false;$('off').hidden=true;
  $('powerButton').title='Exit simulation';$('powerButton').setAttribute('aria-label','Exit simulation');
  goTab(0);
}
function action(name){
  const here=chosen;
  if(name==='Save as User Defaults'){
    confirmAction(name,'Keep the current '+bios.id+' settings as user defaults in this browser?',()=>{
      bios.user={...bios.pending};
      message(bios.persist()?'User defaults saved':'User defaults kept for this session');
    });return;
  }
  if(name==='Restore User Defaults'||name==='Restore Defaults'){
    const user=name==='Restore User Defaults';
    if(user&&!bios.user)return notice(name,'No user defaults have been saved for '+bios.id+'.');
    confirmAction(name,user?'Load your saved user defaults?':'Load optimized defaults for '+bios.id+'?',()=>{
      if(user)bios.pending={...bios.user};else bios.defaults();
      render(here,true);message('Defaults loaded');
    });return;
  }
  if(name.startsWith('Save Changes')||name.startsWith('Discard Changes')){
    const save=name.startsWith('Save'),exit=name.endsWith('Exit'),reset=name.endsWith('Reset');
    const prompt=(save?'Save changes in this browser':'Discard unsaved changes')+
      (exit?' and exit Setup':reset?' and restart the simulation':'')+'?';
    confirmAction(name,prompt,()=>{
      let ok=true;
      if(save)ok=bios.save();else bios.discard();
      render(here,true);
      if(!ok){notice('Session only','Storage is unavailable. Saved values will last until you close or reload this page.');return;}
      if(exit)turnOff();
      else {
        if(reset)goTab(0);
        message(save?'Changes saved locally':'Changes discarded');
      }
    });return;
  }
  if(name.startsWith('UEFI OS')||name.includes('EFI Shell')){
    notice('Boot Override',name+'\n\nThis is a simulated boot target. No operating system or EFI program will start.');
    return;
  }
  notice(name,'This operation needs a firmware service. The simulator only models setup values.');
}
function review(){
  const keys=bios.changes();
  const body=openDialog('Pending Changes',true);
  if(!keys.length)body.append(el('p','No pending changes for '+bios.id+'.'));
  for (const k of keys) {
    const r=bios.byKey[k];
    const div=el('div',null,'changeLine');
    div.append(button('[Undo]',()=>{
      bios.set(k,bios.previous(k));render(chosen,true);review();
    }),el('span',r.label),el('small',bios.forms[r.parent].title+'   '+display(r,bios.previous(k))+' → '+display(r)));
    body.append(div);
  }
  actionBar(keys.length?[['Save',()=>action('Save Changes')],['Discard',()=>action('Discard Changes')],['Back',closeDialog]]:[['OK',closeDialog]]);
}
function search(){
  const body=openDialog('Search Settings',true);
  const input=el('input'),results=el('div',null,'results');
  input.placeholder='Type a setting or menu name';input.setAttribute('aria-label','Search settings');input.autocomplete='off';
  body.append(input,results);
  const index=bios.index(locked);
  const normalize=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
  function jump({path,r}){
    tab=bios.tabs.indexOf(path[0]);trail=path.slice(1);
    closeDialog();
    if(r.kind==='link'&&editable(r))trail.push(r);
    render(r);
    if(items.includes(r))select(r,true,true);
    else if(r.id!=null) {
      const target=$('rows').querySelector('[data-qid="'+r.id+'"]');
      if(target){
        ensureVisible(target,scrollBox,true);
        message('Unavailable with the current settings');
      }
    }
  }
  function update(){
    const q=normalize(input.value);
    let found;
    if(q){
      found=index.filter(({r,path})=>{
        const text=normalize(r.label+' '+(r.key||'')+' '+path.at(-1).label);
        return text.includes(q)||normalize(path.at(-1).label+' '+r.label).includes(q);
      });
      const rank=r=>normalize(r.label)===q?0:normalize(r.label).startsWith(q)?1:normalize(r.label).includes(q)?2:3;
      found.sort((a,b)=>rank(a.r)-rank(b.r));
    } else found=index.filter(({r})=>['CPU Configuration','Power & Performance','C states','Core/IA VR Settings','PCI Express Root Port 5','Secure Boot','Boot Option #1','PCH-IO Configuration'].includes(r.label)&&!bios.disabled(r,locked));
    results.replaceChildren();
    for(const match of found.slice(0,120)){
      const {path,r}=match;
      const btn=button(r.label+(r.key?'  ['+display(r)+']':''),()=>jump(match));
      btn.append(el('small',path.map(row=>row.label).join(' > ')));
      results.append(btn);
    }
    results.scrollTop=0;
    const keys=listControl(results);
    if(found.length>120) results.append(el('p','Showing the first 120 matches. Add more detail to narrow the results.'));
    if(!found.length)results.append(el('p',locked?'No match. Try Unlocked menus.':'No matching setting in the current menus.'));
    modal.keys=k=>['Home','End'].includes(k)&&document.activeElement===input?false:keys(k);
  }
  input.oninput=update;update();input.focus();
}

function showShortcuts(){
  const body=openDialog('General Help',true);
  body.append(el('p','Click a menu or use the keyboard. Edits stay in your browser. The simulator cannot access your hardware.'));
  for(const [key,label] of keyList){
    const row=el('div',null,'row pair');row.append(el('span',key),el('span',label));body.append(row);
  }
  body.append(el('p','/    Search settings\nPgUp / PgDn    Move one page\nHome / End     First or last item\n*    Unsaved change'));
  actionBar([['OK',closeDialog]]);
}
function showInfo(){
  const body=openDialog('About BIOS Simulator',true);
  for(const p of [
    'BKHD 1744NP-12   /   Intel Core i3-1215U',
    'Explore the English Setup forms for GF1744NP12V11R004 and 1744NP12V11S006 (S006B). R004 uses the 73 visibility changes in the tested unhide-menus build. S006B uses a simulated unlock.',
    'All settings models the experimental unhide-all build. It removes many hardware and parent-setting checks, so options can appear together that a real system would never show.',
    'The profiles start from board defaults where available. Hardware readings, boot targets, and some conditional menus are modeled. Main is condensed, with more detail in System Information.',
    'Saving affects only this browser. The two profiles keep separate values. No firmware is loaded or written.'
  ])body.append(el('p',p));
  const line=el('p','WebPlus IBM VGA 9x16 by VileR · ');
  for(const [name,url] of [['Oldschool PC Fonts','https://int10h.org/oldschool-pc-fonts/'],['CC BY-SA 4.0','https://creativecommons.org/licenses/by-sa/4.0/']]){
    const a=el('a',name);a.href=url;a.target='_blank';a.rel='noopener noreferrer';line.append(a,' ');
  }
  body.append(line);actionBar([['OK',closeDialog]]);
}
function closePicker(){
  if(!picker)return;
  picker.menu.hidden=true;picker.control.setAttribute('aria-expanded','false');picker=null;
}
function openPicker(control,menu,options){
  const active=picker?.menu===menu;
  closePicker();
  if(modal)closeDialog();
  if(active)return;
  picker={control,menu};
  control.setAttribute('aria-expanded','true');
  menu.replaceChildren();
  for(const [title,description,selected,fn] of options){
    const b=button(null,()=>{closePicker();fn();focusScreen();});
    b.append(el('b',title));
    if(selected)b.append(icon('check'));
    b.append(el('small',description));
    menu.append(b);
  }
  menu.hidden=false;
}
function switchBuild(next){
  if(next===bios)return;
  const oldTrail=trail, oldChosen=chosen;
  next.all=bios.all;
  bios=next;
  if(isOff)return resume();
  trail=[];
  for(const r of oldTrail){
    const item=bios.rows(currentForm(),locked).find(q=>q.kind==='link'&&q.label===r.label&&editable(q));
    if(!item)break;
    trail.push(item);
  }
  const match=bios.rows(currentForm(),locked).find(r=>r.kind===oldChosen?.kind&&r.label===oldChosen?.label);
  render(match);
  if(match&&items.includes(match))select(match,true,true);
}
function switchMode(stock,all=false){
  if(stock===locked&&bios.all===all)return;
  bios.all=all;
  const path=trail;
  locked=stock;trail=[];
  for(const r of path){
    if(!bios.rows(currentForm(),locked).includes(r)||!editable(r))break;
    trail.push(r);
  }
  render(chosen);
}
function keyAction(key) {
  if(isOff){if(key==='Enter')resume();return false;}
  if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(key))move(key);
  else if(key==='ArrowLeft'||key==='ArrowRight')goTab(tab+(key==='ArrowLeft'?-1:1));
  else if(key==='Enter'||key===' ')activate(chosen);
  else if(key==='Escape')backPage();
  else if(key==='+'||key==='='||key==='-')cycle(chosen,key==='-'?-1:1);
  else if(key==='F1')showShortcuts();
  else if(key==='F2')action('Discard Changes');
  else if(key==='F9')action('Restore Defaults');
  else if(key==='F10')action('Save Changes and Exit');
  else if(key==='/')search();
  else if(chosen?.kind==='number'&&/^[0-9]$/.test(key))edit(chosen,key);
  else return false;
  return true;
}
function handleKey(e){
  if(e.metaKey||e.ctrlKey||e.altKey)return;
  const k=e.key;
  if(picker){
    if(k==='Escape'){
      e.preventDefault();picker.control.focus();closePicker();
    } else if(['ArrowUp','ArrowDown'].includes(k)){
      e.preventDefault();
      const opts=[...picker.menu.children],i=opts.indexOf(document.activeElement);
      opts[wrap(i+(k==='ArrowUp'?-1:1),opts.length)].focus();
    }
    return;
  }
  if(modal){
    if(k==='Escape'){e.preventDefault();closeDialog();return;}
    if(k==='Tab'){
      const nodes=[...modal.box.querySelectorAll('button,input,a')];
      if(e.target.tagName==='INPUT'&&['date','time'].includes(e.target.type))return;
      const index=nodes.indexOf(document.activeElement);
      if(index===0&&e.shiftKey||index===nodes.length-1&&!e.shiftKey||index===-1){
        e.preventDefault();nodes[e.shiftKey?nodes.length-1:0].focus();
      }
      return;
    }
    if(['Enter',' '].includes(k)&&e.target.matches('button,a'))return;
    if(modal.keys?.(k))e.preventDefault();
    else if(k.startsWith('F')&&/^F\d+$/.test(k))e.preventDefault();
    return;
  }
  if(['Enter',' '].includes(k)&&e.target.matches('button:not(.row),a'))return;
  if(keyAction(k)){
    e.preventDefault();
    if(!modal&&!isOff)focusScreen();
  }
}
function fullMode(on){
  document.body.classList.toggle('full',on);
  const b=$('fullscreen');
  b.title=on?'Exit full screen':'Full screen';b.setAttribute('aria-label',b.title);
  b.querySelector('use').setAttribute('href',on?'#shrink':'#expand');
  if(on&&innerWidth>760)document.querySelector('main').append(b);
  else document.querySelector('.tools').append(b);
  if(chosen)select(chosen);
}
$('fullscreen').onclick=async()=>{
  if(document.body.classList.contains('full')){
    if(document.fullscreenElement)await document.exitFullscreen();
    fullMode(false);
  }else{
    fullMode(true);
    try{await document.documentElement.requestFullscreen();}catch{}
  }
  focusScreen();
};
document.addEventListener('fullscreenchange',()=>fullMode(!!document.fullscreenElement));
window.addEventListener('resize',()=>{
  if(document.body.classList.contains('full'))fullMode(true);
});
$('build').onclick=()=>openPicker($('build'),$('builds'),profiles.map((p,i)=>[
  p.id,(i?'1744NP12V11S006 · Jun 2024':'GF1744NP12V11R004 · Sep 2023'),p===bios,()=>switchBuild(p)
]));
$('mode').onclick=()=>openPicker($('mode'),$('modes'),[
  ['Stock','Original menu visibility',locked,()=>switchMode(true)],
  ['Unlocked',bios.id==='R004'?'Menus of the modified BIOS':'Simulated menu unlock',!locked&&!bios.all,()=>switchMode(false)],
  ['All settings','Experimental unhide-all view',bios.all,()=>switchMode(false,true)]
]);
$('powerButton').onclick=()=>{
  if(modal)closeDialog();
  if(isOff)resume();
  else action('Discard Changes and Exit');
};
$('resume').onclick=resume;
$('infoButton').onclick=showInfo;
$('shortcuts').onclick=showShortcuts;
$('find').onclick=()=>{if(isOff)resume();search();};
$('review').onclick=review;
$('resetButton').onclick=()=>{
  confirmAction('Reset '+bios.id,'Clear saved settings, pending changes and user defaults for '+bios.id+' in this browser?',()=>{
    bios.user=null;bios.defaults();bios.saved={};const ok=bios.persist();resume();
    message(ok?bios.id+' reset':'Session reset only');
  });
};
document.addEventListener('pointerdown',e=>{if(picker&&!e.target.closest('.select'))closePicker();});
document.addEventListener('keydown',handleKey);
$('overlay').onclick=e=>{if(e.target===$('overlay'))closeDialog();};
for(const [key,label,actionKey] of keyList){
  const b=button(null,()=>{focusScreen();keyAction(actionKey);});
  b.append(el('span',key),el('span',label));$('keys').append(b);
}
setInterval(()=>{
  if(!modal&&!isOff && $('clock')){
    $('clock').textContent='['+clockReading(bios.value(bios.byId[10]))+']';
  }
},1000);
render();
