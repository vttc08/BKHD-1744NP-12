// The two exports have different form IDs, condition tables and variable layouts.
// Only the six entry forms are shared across the two builds.
const ROOT_FORM = 0x2710;
const MAIN = 0x2711, ADVANCED = 0x2712, CHIPSET = 0x2713, BOOT = 0x2715, EXIT = 0x2716;
const space = {kind:'space', label:''};
const heading = label => ({kind:'heading',label});
const info = (label,value) => ({kind:'info',label,value});
const link = (label,to,help) => ({kind:'link',label,to,help});
const storagePrefix = 'bkhd.aptio.1.';
const nvmeModel = 'NVMe SSD-001';
const sataModel = 'SATA SSD-002';
const disks = [nvmeModel, sataModel];
const datePart = n => String(n).padStart(2,'0');
function localClock() {
  const t = new Date();
  return {
    date:[t.getFullYear(),datePart(t.getMonth()+1),datePart(t.getDate())].join('-'),
    time:[t.getHours(),t.getMinutes(),t.getSeconds()].map(datePart).join(':')
  };
}

// Fill fields that the firmware normally obtains from board drivers. Values are
// illustrative where a driver, installed device or live sensor would be needed.
function boardProfile(data) {
  const r004 = data.id === 'R004';
  const forms = data.forms;
  // Runtime capabilities observed on the 2P + 4E test platform.
  const capabilities = r004 ? [4665,4623,4515,4587,4586] : [4716,4674,4566,4638,4637];
  capabilities.forEach((qid,i)=>data.refs[qid]=[2,4,1,1,0][i]);
  const iaReadings = {
    'Current AC Loadline':'280','Current DC Loadline':'280','Current Psi1 Threshold':'80',
    'Current Psi2 Threshold':'20','Current Psi3 Threshold':'4','Current Imon Slope':'0',
    'Current Imon Offset':'1','Current VR Current Limit':'2000','Current Tdc Current Limit':'2000',
    'Current Voltage Limit':'1600'
  };
  const main = forms[MAIN].rows;
  const field = name => main.find(r=>r.label===name);
  const extended = [
    info('BIOS Vendor','American Megatrends'),info('Core Version','5.27'),
    info('Compliancy','UEFI 2.8; PI 1.7')
  ].map(row=>({...row,unlocked:true}));
  const clock = localClock();
  const date = field('System Date'), time = field('System Time');
  date.help = 'Set the system date. Use Tab to switch between month, day and year.';
  time.help = 'Set the system time. Use Tab to switch between hours, minutes and seconds.';
  Object.assign(data.base,{[date.key]:clock.date,[time.key]:0});
  forms[MAIN].rows = [
    heading('BIOS Information'), ...extended,
    info('BIOS Version', r004 ? 'GF1744NP12V11R004' : '1744NP12V11S006'),
    info('Build Date and Time',r004?'09/06/2023 17:52:22':'06/18/2024 13:14:14'),
    info('Access Level','Administrator'),space,
    heading('Processor Information'),info('Processor Type','Intel Core i3-1215U'),
    info('Processor Speed','1200 MHz'), info('Total Memory','32768 MB'),
    info('Memory Frequency','2400 MHz'),space,
    date,time,field('System Language'),space,
    link('System Information','system','View processor, chipset and board information.')
  ];
  forms.system = {title:'System Information', rows:main.filter(r=>!r.key)};
  const values = {
    'BIOS Vendor':'American Megatrends','Core Version':'5.27',Compliancy:'UEFI 2.8; PI 1.7',
    'Project Version': r004?'1AYRT 0.33 x64':'N/A', 'Embedded Controller Version':'ADL-EC:01.12',
    'Silicon Version':r004?'0C.00.93.20':'N/A','FSP version':r004?'0C.01.93.20':'N/A',
    'RC version':r004?'0C.00.93.20':'N/A','FSP Mode':'Dispatch Mode','Board Name':'BKHD 1744NP-12',
    'Brand String':'12th Gen Intel(R) Core(TM) i3-1215U',Type:'12th Gen Intel(R) Core(TM) i3-1215U',
    'Speed':'1200 MHz','ID':'0x906A4','Number of Efficient-cores':'4Core(s) / 4Thread(s)',
    'Number of Performance-cores':'2Core(s) / 4Thread(s)','Microcode Revision':r004?locked=>locked?'0x426':'0x43B':'0x426',
    'PCH SKU':'P Premium', 'CPU Temperature':'+31 C','CPU Fan Speed':'1801 RPM',
    'VMX':'Supported','SMX/TXT':'Not Supported','VT-d':'Supported','Minimum length':'3',
    'Maximum length':'20', 'SATA Port 1':sataModel, 'SATA Port 2':'Not Present',
    'SATA Port 3':'Not Present','PCH LAN Controller':'No GbE Region'
  };
  for (const r of forms[MAIN].rows) if (r.kind==='info') values[r.label]=r.value;
  let section;
  for (const r of forms.system.rows) {
    if(r.kind==='heading') section=r.label;
    if(r.label==='Name') r.value=section==='PCH Information'?'PCH-P':'AlderLake ULT';
    if(r.label==='Stepping') r.value=section==='PCH Information'?'A1':'R0';
  }
  const boot = forms[BOOT];
  boot.rows = boot.rows.slice(0,boot.rows.findIndex(r=>r.label==='Driver Option Priorities'));
  boot.rows.push(heading('Boot Option Priorities'));
  const saved = forms[EXIT].rows;
  for (let i=0;i<2;i++) {
    const key = 'boot'+i;
    data.base[key]=i;
    boot.rows.push({key,kind:'choice',label:'Boot Option #'+(i+1),help:'Sets the system boot order.',
      options:[...disks.map((d,i)=>[i,'UEFI OS ('+d+')']), [2,'Disabled']]});
    saved.splice(-1,0,{kind:'action',label:'UEFI OS ('+disks[i]+')',help:'Boot from this device once.'});
  }
  // Model the two populated storage slots and the lane assignment recorded in Setup.
  forms[ADVANCED].rows = forms[ADVANCED].rows.filter(r=>r.label!=='Trusted Computing' ||
    forms[r.to].rows.some(q=>q.label==='TPM 2.0 Device Found'));
  forms[ADVANCED].rows.push(link('NVMe Configuration','nvme','NVMe controller and drive information.'));
  forms.nvme={title:'NVMe Configuration',rows:[heading('NVMe Configuration'),space,
    info('Model Number',nvmeModel),info('Capacity','1024 GB'),info('Interface','PCI Express x4')]};
  for(const [id,f] of Object.entries(forms)){
    const pch = f.title==='PCI Express Configuration' && f.rows.some(q=>q.label==='DMI Link ASPM Control');
    if(f.title==='Serial Port Console Redirection'){
      const secondPort=f.rows.findLastIndex(r=>r.label==='Console Redirection'&&r.key);
      if(secondPort>0)f.rows.splice(secondPort-1,0,heading('COM1 (Disabled)'));
    }
    f.rows=f.rows.filter(r=>{
      if(r004 && f.title==='Core/IA VR Settings' && Object.hasOwn(iaReadings,r.label)) r.value=iaReadings[r.label];
      if(!pch && f.title==='PCI Express Configuration' && r.kind==='info' && r.label.startsWith('PCI Express Root Port '))return false;
      if(f.title==='PCH-IO Configuration' && r.label==='PCH LAN Controller' && r.key)r.extended=true;
      if(r.kind==='info' && Object.hasOwn(values,r.label)) r.value=values[r.label];
      if(r.to===Number(id) || (r.to!=null && !forms[r.to])) r.kind='action';
      if(r.kind==='password'){
        data.base[r.key]=0;
        r.kind='choice'; r.options=[[0,'Not Installed'],[1,'Installed']];
        r.help='Simulate a password status. No password is collected.';
      }
      if(r.kind==='string') data.base[r.key]=r.help?.match(/The default value is: (\S+)/)?.[1]||'';
      if(r.label==='Trusted Computing') delete r.guards;
      if(!r004 && ['Power & Performance','Discrete Thunderbolt(TM) Configuration'].includes(f.title))
        r.guards?.forEach(i=>data.rules[i][3]=true);
      if(/^(P\d Fused Max Core Ratio|Intel\(R\) Turbo Boost Max Technology 3.0|HwP Fast MSR Support)/.test(r.label))r.extended=true;
      if(r.label==='Intel(R) Speed Shift Technology Interrupt Control' && f.title==='Power & Performance')r.extended=true;
      if(r.label==='Current Tcc Activation Offset') r.value='20';
      if(pch && /^PCI Express Root Port \d+$/.test(r.label)) {
        const port=Number(r.label.split(' ').at(-1));
        delete r.guards;
        if(port>=5 && port<=11)return r.kind==='link';
        if(r.kind==='link'){r.extended=true;return true;}
        r.standardOnly=true;
        return port<=12 && r.value==='Lane configured as USB/SATA/UFS';
      }
      return true;
    });
    if(f.title==='Display setup menu')f.rows.push(info('Video Output','Integrated Graphics'),info('Setup Resolution','800 x 600'));
    if(f.title==='Driver Health' && !f.rows.some(r=>r.label))
      f.rows=[heading('Driver Health'),space,info('Driver status','Healthy')];
  }
  return data;
}

// Evaluate the postfix conditions attached to rows and individual choices.
// A missing capability is unknown. A guard only blocks a row when positively true.
function evaluate(program,read) {
  const stack = [];
  for (const op of program) {
    if(typeof op==='number') { stack.push(op); continue; }
    if(Array.isArray(op)){
      const [type,id,...args]=op, v=read(id);
      stack.push(type==='read'||v==null ? v : Number(args.includes(v)));
      continue;
    }
    const b=stack.pop();
    if(op==='Not'){stack.push(b==null?undefined:Number(!b));continue;}
    const a=stack.pop();
    if(op==='Or' && (a||b)) stack.push(1);
    else if(op==='And' && (a===0||b===0)) stack.push(0);
    else if(a==null || b==null) stack.push(undefined);
    else switch(op) {
      case 'Or': case 'And':stack.push(Number(op==='Or' ? a||b : a&&b));break;
      case 'Equal':stack.push(Number(a===b));break;
      case 'NotEqual':stack.push(Number(a!==b));break;
      case 'LessThan':stack.push(Number(a<b));break;
      case 'LessEqual':stack.push(Number(a<=b));break;
      case 'GreaterEqual':stack.push(Number(a>=b));break;
      case 'BitwiseAnd':stack.push(a&b);break;
      default:return false;
    }
  }
  return !!stack[0];
}

class Setup {
  constructor(data) {
    this.data=boardProfile(data);
    this.forms=data.forms;
    this.id=data.id;
    this.all=false;
    this.tabs=this.forms[ROOT_FORM].rows;
    this.byId={}; this.byKey={};
    for(const [id,f] of Object.entries(this.forms)) {
      for(const r of f.rows) {
        r.parent=id;
        if(r.key) {
          this.byId[r.id]=r.key;
          this.byKey[r.key]??=r;
        }
      }
    }
    this.store=storagePrefix+this.id;
    this.saved={};this.user=null;
    try {
      const existing=JSON.parse(localStorage.getItem(this.store));
      if(existing) {
        this.saved=this.valid(existing.saved);
        this.user=existing.user?this.valid(existing.user):null;
      }
    } catch {}
    this.discard();
  }
  valid(changes){
    return Object.fromEntries(Object.entries(changes||{}).filter(([k,v])=>{
      const r=this.byKey[k];
      if(r?.kind==='date'&&!/^\d{4}-\d\d-\d\d$/.test(v))return false;
      if(!r || typeof v!==typeof this.data.base[k]) return false;
      if(r.kind==='time')return Number.isInteger(v)&&Math.abs(v)<86400;
      if(r.kind==='choice') return r.options.some(o=>o[0]===v);
      if(r.kind==='number') return Number.isSafeInteger(v) && v>=r.range[0] && v<=r.range[1];
      return typeof v==='string' && v.length<=256;
    }));
  }
  persist() {
    try {
      localStorage.setItem(this.store,JSON.stringify({saved:this.saved,user:this.user}));
      return true;
    } catch { return false; }
  }
  defaults(){ this.pending={}; }
  discard(){ this.pending={...this.saved}; }
  save(){this.saved={...this.pending};return this.persist();}
  previous(key){return this.saved[key]??this.data.base[key];}
  value(key){return this.pending[key]??this.data.base[key];}
  changed(key){return this.value(key)!==this.previous(key);}
  changes(){return [...new Set([...Object.keys(this.saved),...Object.keys(this.pending)])].filter(k=>this.changed(k));}
  set(key,value){
    if((key==='boot0'||key==='boot1')&&value!==2) {
      const other=key==='boot0'?'boot1':'boot0';
      if(this.value(other)===value) this.assign(other,this.value(key));
    }
    this.assign(key,value);
  }
  assign(key,value) {
    if(value===this.data.base[key]) delete this.pending[key];
    else this.pending[key]=value;
  }
  condition(indices,locked,gray=false){
    return indices?.some(i=>{
      const [grayed,removed,expr,extended]=this.data.rules[i];
      if(grayed!==gray||!locked&&(this.all?extended:removed)) return false;
      return evaluate(expr,id=>this.data.refs[id]??this.value(this.byId[id]));
    })||false;
  }
  rows(form,locked) {
    const rows=[], seen=new Set();
    for(const r of this.forms[form].rows) {
      if(r.extended && (locked||!this.all) || r.standardOnly && this.all && !locked)continue;
      if(locked&&r.unlocked || this.condition(r.guards,locked)) continue;
      if(r.kind==='space' && (!rows.length||rows.at(-1).kind==='space')) continue;
      if(['link','info','action'].includes(r.kind)) {
        const id=r.kind+r.label+(r.kind==='link'?r.to:'');
        if(seen.has(id)) continue;
        seen.add(id);
      }
      rows.push(r);
    }
    if(rows.at(-1)?.kind==='space') rows.pop();
    return rows;
  }
  disabled(r,locked){
    return !!r.readonly || this.condition(r.guards,locked,true);
  }
  options(r,locked){
    const available=r.options.filter(o=>!this.condition(o[2],locked));
    return available.length?available:r.options;
  }
  index(locked) {
    const paths = new Map(), list=[];
    const visit=(id,path)=>{
      if(paths.has(id)) return;
      paths.set(id,path);
      for(const r of this.rows(id,locked)){
        if(!r.key && !['link','action'].includes(r.kind)) continue;
        list.push({path,r});
        if(r.kind==='link'&&!this.disabled(r,locked)) visit(r.to,[...path,r]);
      }
    };
    this.tabs.forEach(tab=>visit(tab.to,[tab]));
    return list;
  }
}
