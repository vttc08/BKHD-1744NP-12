#!/usr/bin/env node
// Command line for the BIOS Builder in docs/bios-builder. Needs Node 20 or newer, nothing else.
//
//   node biosmod.mjs info DUMP|MICROCODE
//   node biosmod.mjs compare READ1 READ2
//   node biosmod.mjs build READ1 READ2 --out NEWFOLDER --guard VALUE [--microcode FILE --cpu 06-xx-xx] [--menus]
//
// It never writes to a chip. "build" writes a file only when every check passes.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));
const engine = join(process.env.BIOS_BUILDER ?? resolve(here, '../../../docs/bios-builder'), 'firmware.js');
const stop = message => { console.error(`STOPPED: ${message}`); process.exit(1); };
if (!existsSync(engine)) stop(`the builder is not at ${engine}. Clone https://github.com/vttc08/BKHD-1744NP-12 and set BIOS_BUILDER to its docs/bios-builder folder.`);
const { analyse, build, compareReads, cpuFile, hex, planMicrocode, readGuardRegister, readUpdates } = await import(pathToFileURL(engine));

const INTEL = 'https://github.com/intel/Intel-Linux-Processor-Microcode-Data-Files/raw/main/intel-ucode/';
const rev = n => '0x' + n.toString(16);
const load = path => existsSync(path) ? new Uint8Array(readFileSync(path)) : stop(`${path} does not exist`);
const cpus = covers => [...new Set(covers.map(c => cpuFile(c[0])))];
const full = info => info.map?.BIOS?.[1] === info.size;

function pair(a, b) {
  const x = statSync(a, { throwIfNoEntry: false }), y = statSync(b, { throwIfNoEntry: false });
  if (x && y && x.ino === y.ino && x.dev === y.dev) stop('READ1 and READ2 are the same file. Read the chip a second time.');
  return [load(a), load(b)];
}

async function info(path) {
  const b = load(path);
  let updates = null;
  try { updates = readUpdates(b); } catch { /* not a microcode file, so it should be a dump */ }
  if (updates) {
    for (const u of updates) console.log(`Update     ${rev(u.revision)} from ${u.date}, ${u.size} bytes, for ${cpus(u.covers).join(' ')}`);
    return;
  }
  const i = await analyse(b);
  console.log(`BIOS       ${i.version ? `${i.version.name}, ${i.version.date}` : 'no version found'}`);
  console.log(`Size       ${i.size / 0x100000} MiB, SHA-256 ${i.sha256}`);
  console.log(`Full read  ${full(i) ? 'yes' : 'NO, you can look at it but not build from it'}`);
  console.log(`Flashed    ${i.flashed ? 'yes, a changed copy of this BIOS runs on a real board' : 'no report of a changed copy of this BIOS on a real board'}`);
  if (i.guard?.manifests.length) console.log(`Boot Guard SIGNED (${i.guard.manifests.join(', ')}). The builder refuses this BIOS.`);
  else if (i.guard?.hashes) console.log('Boot Guard the BIOS holds checksums of itself. The builder refuses this BIOS.');
  else console.log('Boot Guard no signature in the file. The register of the running machine must be checked too.');
  if (i.microcode.error) console.log(`Microcode  ${i.microcode.error}`);
  else for (const s of i.microcode.value.slots) {
    console.log(`Microcode  ${rev(s.revision)} from ${s.date} at ${hex(s.offset)}, ${s.size} bytes, room for ${s.room}, for ${cpus(s.covers).join(' ')}`);
  }
  if (i.menus.error) { console.log(`Menus      ${i.menus.error}`); return; }
  const { rules, prompts } = i.menus.value, shown = new Map();
  for (const r of rules) shown.set(r.menu, [...(shown.get(r.menu) ?? []), ...r.entries]);
  console.log(`Menus      ${rules.length} conditions that hide or lock something`);
  for (const [menu, entries] of shown) if (entries.length) console.log(`  ${menu || '(no title)'}: ${[...new Set(entries)].join('; ')}`);
  const power = ['DMI Link ASPM Control', 'ASPM', 'L1 Substates', 'Package C State Limit'].filter(p => prompts.has(p));
  if (power.length) console.log(`Power      this BIOS has ${power.join(', ')}`);
}

async function compare(a, b) {
  const [x, y] = pair(a, b), i = await analyse(x);
  if (!full(i)) stop('this is not a full read of the chip');
  const other = (await analyse(y).catch(() => null))?.version;
  if (other && i.version && other.name !== i.version.name) stop(`these are two different BIOS versions, ${i.version.name} and ${other.name}, not two reads of one chip`);
  compareReads(x, y, i);
  let bytes = 0;
  const places = [];
  for (let n = 0; n < x.length; n++) if (x[n] !== y[n]) {
    bytes++;
    if (places.length && n - places.at(-1)[1] < 0x1000) places.at(-1)[1] = n; else places.push([n, n]);
  }
  if (!bytes) { console.log('OK, both reads are identical.'); return; }
  const area = n => n >= i.map.ME?.[0] && n < i.map.ME[1] ? 'management engine' : n >= i.map.GbE?.[0] && n < i.map.GbE[1] ? 'network' : 'settings';
  console.log(`${bytes} bytes differ, all where a running machine writes:`);
  for (const [from, to] of places.slice(0, 20)) console.log(`  ${hex(from)}-${hex(to)} ${area(from)}`);
  if (places.length > 20) console.log(`  and ${places.length - 20} more places`);
  console.log('Read from the running mini PC, or did it run between the reads? Then this is normal.');
  console.log('Read with the clip while it stayed unplugged? Then the reads must be identical. Reseat the clip and read again.');
}

async function make(a, b, o) {
  if (!o.out) stop('--out NEWFOLDER is missing');
  if (existsSync(o.out)) stop(`${o.out} already exists. Use a new folder.`);
  if (!o.microcode && !o.menus) stop('nothing to do. Add --microcode FILE --cpu 06-xx-xx, or --menus.');
  if (!o.guard) stop('--guard is missing. It is the output of "rdmsr -p 0 0x13a" on the mini PC itself.');
  const guard = readGuardRegister(o.guard) ?? stop(`"${o.guard}" is not a value from rdmsr`);
  const [first, second] = pair(a, b);
  let updates = [];
  if (o.microcode) {
    if (!/^[0-9a-f]{2}-[0-9a-f]{2}-[0-9a-f]{2}$/.test(o.cpu ?? '')) stop('--cpu is missing. It is family-model-stepping of the CPU in the mini PC, for example 06-be-00.');
    updates = readUpdates(load(o.microcode));
    const { microcode } = await analyse(first);
    if (microcode.error) stop(microcode.error);
    const mine = planMicrocode(microcode.value.slots, updates).filter(p => cpus(p.slot.covers).includes(o.cpu));
    if (!mine.length) stop(`this BIOS has no microcode for ${o.cpu}. Check the CPU, and that the dump is from this machine.`);
    if (mine.some(p => p.state === 'none')) stop(`${o.microcode} has nothing for ${o.cpu}. The right file is ${INTEL}${o.cpu}`);
    if (mine.every(p => p.state === 'current')) stop(`the BIOS already has ${rev(mine[0].slot.revision)} for ${o.cpu}, the file has ${rev(mine[0].update.revision)}`);
  }
  const r = await build(first, { second, updates, menus: Boolean(o.menus), guard }, text => console.log(`${text} ...`));
  const regions = r.regions.map((_, n) => `-i r${n}`).join(' ');
  const report = [
    `BIOS: ${r.info.version?.name ?? 'unknown'}`, `Your dump: SHA-256 ${r.info.sha256}`, `bios.bin:  SHA-256 ${r.sha256}`, '',
    'Changes:',
    ...r.plan.map(p => `- microcode at ${hex(p.slot.offset)}: ${rev(p.slot.revision)} -> ${rev(p.update.revision)} (${p.update.date}), for ${cpus(p.slot.covers).join(' ')}`),
    ...(o.menus ? [`- ${r.info.menus.value.rules.length} menu conditions switched off`] : []), '',
    'Checks that passed:', ...r.checks.map(c => `- ${c}`), '',
    r.info.flashed ? 'A changed copy of this BIOS runs on a real board. This exact file has not been flashed.'
      : 'Nobody has reported flashing a changed copy of this BIOS. The checks do not prove that the board starts.', '',
    'Write with the programmer: flashrom -p ch341a_spi -w bios.bin',
    `Write from Linux on the mini PC: flashrom -p internal -l bios.layout ${regions} -N -w bios.bin`, ''].join('\n');
  mkdirSync(o.out, { recursive: true });
  writeFileSync(join(o.out, 'bios.bin'), r.image);
  writeFileSync(join(o.out, 'bios.layout'), r.layout);
  writeFileSync(join(o.out, 'report.txt'), report);
  console.log(`\n${report}\nWritten to ${resolve(o.out)}`);
}

let parsed;
try {
  parsed = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, guard: { type: 'string' }, microcode: { type: 'string' }, cpu: { type: 'string' }, menus: { type: 'boolean' } } });
} catch (e) { stop(e.message); }
const [command, ...files] = parsed.positionals;
try {
  if (command === 'info' && files.length === 1) await info(files[0]);
  else if (command === 'compare' && files.length === 2) await compare(...files);
  else if (command === 'build' && files.length === 2) await make(...files, parsed.values);
  else stop('usage: biosmod.mjs info DUMP|MICROCODE | compare READ1 READ2 | build READ1 READ2 --out NEWFOLDER --guard VALUE [--microcode FILE --cpu 06-xx-xx] [--menus]');
} catch (e) { stop(e.message); }
