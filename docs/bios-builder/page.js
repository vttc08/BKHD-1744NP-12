const $ = id => document.getElementById(id);
const hex = n => '0x' + n.toString(16);
const el = (tag, text, attrs = {}) => Object.assign(document.createElement(tag), text === undefined ? attrs : { textContent: text, ...attrs });

const CPUS = {
  '06-9a-03': '12th gen, for example i5-1240P', '06-9a-04': '12th gen, for example i3-1215U, i5-1235U, Pentium 8505',
  '06-ba-02': '13th gen P and H', '06-ba-03': '13th gen U, for example i3-1315U, i5-1335U',
  '06-be-00': 'N95, N97, N100, N150, N200, i3-N305', '06-97-02': '12th gen desktop', '06-97-05': '12th gen desktop',
  '06-bf-02': '13th/14th gen desktop', '06-bf-05': '13th/14th gen desktop', '06-b7-01': '13th/14th gen desktop',
  '06-9c-00': 'N5095, N5105, N6005', '06-96-01': 'J6412, J6413', '06-8c-01': '11th gen mobile',
};
const cpuFile = s => [(s >> 8 & 15) + (s >> 20 & 255), s >> 4 & 15 | s >> 12 & 240, s & 15].map(n => n.toString(16).padStart(2, '0')).join('-');

const worker = new Worker('worker.js', { type: 'module' }), waiting = new Map();
let count = 0;
worker.onmessage = ({ data }) => {
  if (data.progress) return say('buildStatus', data.progress + ' …');
  const [resolve, reject] = waiting.get(data.id);
  waiting.delete(data.id);
  data.error ? reject(new Error(data.error)) : resolve(data.value);
};
worker.onerror = () => say('readStatus', 'This browser cannot run the builder. Use a current Firefox, Chrome, Edge or Safari.', 'bad');
const ask = (task, input) => new Promise((resolve, reject) => { waiting.set(++count, [resolve, reject]); worker.postMessage({ id: count, task, input }); });

function say(id, text, kind = '') { $(id).textContent = text; $(id).className = 'status ' + kind; }

const state = { info: null, second: false, same: false, microcode: false, urls: [] };

function dropZone(input, use) {
  const zone = input.closest('.drop'), label = zone.querySelector('span');
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    label.textContent = file.name;
    zone.classList.add('full');
    if (file.size > 0x4000000) return use(null, file);
    use(new Uint8Array(await file.arrayBuffer()), file);
  });
  for (const e of ['dragenter', 'dragover']) zone.addEventListener(e, () => zone.classList.add('over'));
  for (const e of ['dragleave', 'drop']) zone.addEventListener(e, () => zone.classList.remove('over'));
}

function refresh() {
  const { info } = state, ready = info && info.full && state.same;
  $('s2').hidden = !info || !ready;
  $('s3').hidden = !ready;
  const guard = guardState();
  $('build').disabled = !(ready && guard === 'off' && $('haveBackup').checked && ($('untested').checked || info.flashed)
    && ($('wantMicrocode').checked || $('wantMenus').checked) && (!$('wantMicrocode').checked || state.microcode));
}

function forgetResult() {
  $('s4').hidden = true;
  state.urls.splice(0).forEach(URL.revokeObjectURL);
  say('buildStatus', '');
}

async function compare() {
  state.same = false;
  if (state.info && state.second) {
    try {
      const equal = await ask('compare');
      state.same = true;
      say('readStatus', equal ? 'Both reads are identical.' : 'Both reads match. They differ only where the running mini PC writes, which is normal.', 'good');
    } catch (e) { say('readStatus', `Don't use these reads: ${e.message}`, 'bad'); }
  } else if (state.info) say('readStatus', state.info.full ? 'Now pick the second read.' : 'This is not a full read of a chip. You can look at it here, but not build from it.', 'warn');
  refresh();
}

function describe(info) {
  const box = $('found'), rows = el('dl');
  const row = (name, value) => rows.append(el('dt', name), el('dd', value));
  box.replaceChildren(rows);
  row('BIOS', info.version ? `${info.version.name}, ${info.version.date}` : 'no version found');
  row('Chip', `${info.size / 0x100000} MB`);
  row('Tested', info.flashed ? 'Yes. A changed copy of this BIOS runs on a real board.' : 'No. Nobody has reported flashing a changed copy of this BIOS.');
  if (info.guard?.manifests.length) row('Boot Guard', `Signed by the vendor (${info.guard.manifests.join(', ')}). This page will not change it.`);
  else if (info.guard?.hashes) row('Boot Guard', 'The BIOS holds checksums of itself. This page will not change it.');
  if (info.menus.error) row('Menus', info.menus.error);
  else {
    row('Hidden menus', `${info.menus.rules.length} rules that hide something`);
    if (info.menus.useful.length) row('Power settings', info.menus.useful.join(', '));
  }
  if (info.microcode.error) { row('Microcode', info.microcode.error); return; }
  const groups = new Map();
  for (const s of info.microcode.slots) {
    const key = s.covers.map(c => c[0]).join() + s.revision;
    groups.set(key, { ...s, copies: (groups.get(key)?.copies ?? 0) + 1 });
  }
  const table = el('table'), head = el('tr');
  head.append(...['Microcode for', 'Revision', 'Date', 'Copies'].map(t => el('th', t)));
  table.append(head);
  for (const g of groups.values()) {
    const tr = el('tr');
    tr.append(...[[...new Set(g.covers.map(c => cpuFile(c[0])))].join(', '), hex(g.revision), g.date, g.copies].map(t => el('td', t)));
    table.append(tr);
  }
  const wrap = el('div', undefined, { className: 'table' });
  wrap.append(table);
  box.append(wrap);
}

function offer(info) {
  const cpu = $('cpu');
  $('wantMicrocode').disabled = !!info.microcode.error;
  $('wantMicrocode').checked = !info.microcode.error;
  if (!info.microcode.error) {
    const signatures = [...new Set(info.microcode.slots.flatMap(s => s.covers.map(c => c[0])))];
    cpu.replaceChildren(...(signatures.length > 1 ? [el('option', 'Choose …', { value: '' })] : []),
      ...signatures.map(s => el('option', `${cpuFile(s)}${CPUS[cpuFile(s)] ? ` · ${CPUS[cpuFile(s)]}` : ''}`, { value: s })));
  }
  chooseCpu();
  const rules = info.menus.rules ?? [];
  $('wantMenus').disabled = !rules.length;
  $('wantMenus').checked = false;
  $('menuText').textContent = 'Switches off the rules that hide entries whatever you set. Rules that depend on other settings or on the hardware stay. It changes no setting by itself.';
  $('menuList').replaceChildren(...rules.filter(r => r.entries.length).map(r => el('li', `${r.menu || 'Setup'}: ${r.entries.join(', ')}`)));
  if (!rules.length) $('wantMenus').closest('.check').querySelector('b').textContent = 'Show the hidden menus (none found that this page can show)';
  else $('wantMenus').closest('.check').querySelector('b').textContent = 'Show the hidden menus';
  $('untestedRow').hidden = info.flashed;
}

function chooseCpu() {
  state.microcode = false;
  say('microcodeStatus', '');
  const s = +$('cpu').value, get = $('getFile'), zone = $('microcode').closest('.drop');
  get.hidden = zone.hidden = !s;
  zone.classList.remove('full');
  zone.querySelector('span').textContent = 'Choose or drop a file';
  if (s) get.replaceChildren('Download ', el('a', cpuFile(s), { href: `https://github.com/intel/Intel-Linux-Processor-Microcode-Data-Files/raw/main/intel-ucode/${cpuFile(s)}`, target: '_blank', rel: 'noopener' }), ' from Intel, then pick it here:');
  refresh();
}

function guardState() {
  const t = $('guard').value.trim().replace(/^0x/i, '');
  if (!t) return '';
  if (!/^[0-9a-f]{1,16}$/i.test(t)) return 'wrong';
  return BigInt('0x' + t) & 0x71n ? 'on' : 'off';
}

dropZone($('read1'), async bytes => {
  forgetResult();
  state.info = null;
  $('found').hidden = true;
  refresh();
  say('readStatus', 'Looking into the file …');
  try {
    if (!bytes) throw new Error('this file is too big for a BIOS dump');
    state.info = await ask('first', bytes);
  } catch (e) { return say('readStatus', `This file can't be used: ${e.message}`, 'bad'); }
  describe(state.info);
  offer(state.info);
  $('found').hidden = false;
  compare();
});
dropZone($('read2'), async bytes => {
  forgetResult();
  state.second = false;
  if (!bytes) return say('readStatus', 'The second file is too big for a BIOS dump.', 'bad');
  await ask('second', bytes);
  state.second = true;
  compare();
});
dropZone($('microcode'), async bytes => {
  forgetResult();
  state.microcode = false;
  try {
    if (!bytes) throw new Error('the file is too big');
    const plan = await ask('microcode', { bytes, signature: +$('cpu').value }), p = plan.find(x => x.state !== 'ready') ?? plan[0];
    state.microcode = p.state === 'ready';
    if (p.state === 'ready') say('microcodeStatus', `${hex(p.from)} becomes ${hex(p.to)} (${p.date}), in ${plan.length} ${plan.length === 1 ? 'place' : 'places'}.`, 'good');
    else if (p.state === 'current') say('microcodeStatus', `Your BIOS already has ${hex(p.from)}. Intel's file has ${hex(p.to)}, which is not newer.`, 'warn');
    else if (p.state === 'too big') say('microcodeStatus', `The new microcode needs ${p.need} bytes, but this BIOS has only ${p.room} for it. This page can't make room.`, 'bad');
    else say('microcodeStatus', 'This file has no update for your CPU. Did you download the right one?', 'bad');
  } catch (e) { say('microcodeStatus', e.message, 'bad'); }
  refresh();
});

$('cpu').addEventListener('change', () => { forgetResult(); chooseCpu(); });
$('guard').addEventListener('input', () => {
  const s = guardState();
  say('guardStatus', { '': '', wrong: 'That does not look like the value. It has only the characters 0-9 and a-f.', off: 'Boot Guard is not active.',
    on: 'Boot Guard is active. Don\'t flash a changed BIOS on this machine.' }[s], { off: 'good', on: 'bad', wrong: 'warn' }[s]);
  forgetResult();
  refresh();
});
for (const id of ['wantMicrocode', 'wantMenus', 'haveBackup', 'untested']) $(id).addEventListener('change', () => { forgetResult(); refresh(); });

$('build').addEventListener('click', async () => {
  forgetResult();
  $('build').disabled = true;
  try {
    const wants = { microcode: $('wantMicrocode').checked, menus: $('wantMenus').checked, guard: $('guard').value };
    const r = await ask('build', wants), { info } = state;
    const report = [`BIOS Builder report`, '', `BIOS           ${info.version ? `${info.version.name}, ${info.version.date}` : 'unknown'}`,
      `Your dump      SHA-256 ${info.sha256}`, `bios.bin       SHA-256 ${r.sha256}`, `Tested board   ${info.flashed ? 'yes' : 'no'}`, '',
      ...r.plan.map(p => `Microcode at ${hex(p.offset)}: ${hex(p.from)} -> ${hex(p.to)} (${p.date})`),
      ...(wants.menus ? ['', `Conditions switched off (${info.menus.rules.length}):`, ...info.menus.rules.map(x => `  [${x.menu}] ${x.gray ? 'greyed out' : 'hidden'}: ${x.entries.join(', ') || 'text only'}`)] : []),
      '', 'Checks passed:', ...r.checks.map(c => `  ${c}`), '', 'Changed regions:', ...r.layout.trim().split('\n').map(l => `  ${l}`), ''].join('\n');
    const link = (name, content) => {
      const url = URL.createObjectURL(new Blob([content], { type: 'application/octet-stream' }));
      state.urls.push(url);
      return el('a', name, { href: url, download: name });
    };
    $('checks').replaceChildren(...r.checks.map(c => el('li', c)));
    $('downloads').replaceChildren(link('bios.bin', r.image), link('bios.layout', r.layout), link('report.txt', report));
    $('internalCommand').textContent = `flashrom -p internal -l bios.layout ${r.regions.map((_, i) => `-i r${i}`).join(' ')} -N -w bios.bin`;
    $('afterText').textContent = r.plan.length ? `The first line must show ${hex(r.plan[0].to)}. The second must not say that Linux updated it from ${hex(r.plan[0].from)}. If it does, the chip still has the old one.`
      : 'The microcode is the same as before, because you did not change it.';
    $('s4').hidden = false;
    say('buildStatus', 'Done. All checks passed.', 'good');
    $('s4').scrollIntoView({ block: 'start' });
  } catch (e) { say('buildStatus', `Nothing was built: ${e.message}`, 'bad'); }
  refresh();
});
