// Finds and replaces parts of an AMI Aptio V flash image. No addresses are built in: everything is read
// from the image. Whatever is not understood raises an error instead of being guessed.
import { decompress, repack } from './lzma.js';

export class FirmwareError extends Error {}
export const fail = message => { throw new FirmwareError(message); };
export const hex = n => '0x' + n.toString(16).toUpperCase();

const view = b => new DataView(b.buffer, b.byteOffset, b.length);
const u16 = (b, o) => b[o] | b[o + 1] << 8;
const u24 = (b, o) => b[o] | b[o + 1] << 8 | b[o + 2] << 16;
const u32 = (b, o) => (u24(b, o) | b[o + 3] << 24) >>> 0;
const u64 = (b, o) => u32(b, o) + u32(b, o + 4) * 2 ** 32;
const align = (n, to) => Math.ceil(n / to) * to;
const ascii = text => Uint8Array.from(text, c => c.charCodeAt(0));
export const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const erased = (b, from, to) => { for (let i = from; i < to; i++) if (b[i] !== 0xff) return false; return true; };
const startsWith = (b, o, what) => { for (let i = 0; i < what.length; i++) if (b[o + i] !== what[i]) return false; return true; };

function* occurrences(b, what) {
  for (let i = b.indexOf(what[0]); i >= 0 && i + what.length <= b.length; i = b.indexOf(what[0], i + 1))
    if (startsWith(b, i, what)) yield i;
}

export function guid(b, o) {
  const h = [...b.subarray(o, o + 16)].map(v => v.toString(16).padStart(2, '0').toUpperCase());
  return `${h[3]}${h[2]}${h[1]}${h[0]}-${h[5]}${h[4]}-${h[7]}${h[6]}-${h[8]}${h[9]}-${h.slice(10).join('')}`;
}
const FFS = { '8C8CE578-8A3D-4F1C-9935-896185C32DD3': 2, '5473C07A-3DCB-4DCA-BD6F-1E9689E7349A': 3 };
const LZMA = 'EE4E5898-3914-4259-9D6E-DC7BD79403CF';
const SETUP = '899407D7-99FE-43D8-9A21-79EC328CAC21';
const NVRAM = 'CEF5B9A3-476D-497F-9FDC-E98143E0422C';
const HASHES = 'CBC91F44-A4BC-4A5B-8696-703451D0B053';
const PAD = 0xf0;

// ---- volumes, files and sections (UEFI PI specification) ----

function fileAt(b, pos, end, format) {
  const attrs = b[pos + 19], large = attrs & 1, head = large ? 32 : 24;
  if (pos + head > end) fail(`cut-off file header at ${hex(pos)}`);
  let sum = 0;
  for (let i = 0; i < head; i++) if (i !== 17 && i !== 23) sum += b[pos + i];
  if (sum & 0xff || b[pos + 23] !== 0xf8 || large && format !== 3) fail(`invalid file header at ${hex(pos)}`);
  const size = large ? u64(b, pos + 24) : u24(b, pos + 20);
  if (size < head || pos + size > end) fail(`invalid file size at ${hex(pos)}`);
  if (attrs & 0x40) {
    let data = b[pos + 17];
    for (let i = pos + head; i < pos + size; i++) data += b[i];
    if (data & 0xff) fail(`file checksum mismatch at ${hex(pos)}`);
  } else if (b[pos + 17] !== 0xaa) fail(`invalid file checksum field at ${hex(pos)}`);
  return { offset: pos, guid: guid(b, pos), type: b[pos + 18], attrs, size, head };
}

export function volumeAt(b, start = 0) {
  const o = start;
  if (o + 0x48 > b.length || !startsWith(b, o + 0x28, ascii('_FVH'))) fail(`no firmware volume at ${hex(o)}`);
  const length = u64(b, o + 0x20), headLength = u16(b, o + 0x30);
  if (length < 0x48 || o + length > b.length || headLength < 0x48 || headLength > 0x200) fail(`invalid volume size at ${hex(o)}`);
  let sum = 0;
  for (let i = 0; i < headLength; i += 2) sum += u16(b, o + i);
  if (sum & 0xffff) fail(`volume checksum mismatch at ${hex(o)}`);
  const system = guid(b, o + 0x10), format = FFS[system];
  const volume = { offset: o, length, system, files: null };
  if (!format) return volume;             // not a file system this tool reads
  const extended = u16(b, o + 0x34), end = o + length;
  let pos = extended ? o + align(extended + u32(b, o + extended + 16), 8) : o + headLength;
  const files = [];
  while (pos < end) {
    if (erased(b, pos, Math.min(pos + 24, end))) {
      if (!erased(b, pos, end)) fail(`data in the free space of the volume at ${hex(o)}`);
      break;
    }
    const f = fileAt(b, pos, end, format);
    files.push(f);
    pos = o + align(f.offset + f.size - o, 8);
  }
  return { ...volume, format, files, free: Math.min(pos, end) };
}

export function flashVolumes(b) {
  const list = [];
  for (let o = 0; o < b.length;) {
    let step = 0x1000;
    if (startsWith(b, o + 0x28, ascii('_FVH'))) {
      let v;
      try { v = volumeAt(b, o); } catch (e) {
        if (!(e instanceof FirmwareError)) throw e;
        const length = u64(b, o + 0x20);
        v = { offset: o, length: length <= b.length - o ? length : 0, files: null, problem: e.message };
      }
      // The settings live in the first file. The running BIOS changes its status byte, so look for the name only.
      for (let i = 0x48; i < 0x100 && !v.settings; i += 8) v.settings = guid(b, o + i) === NVRAM;
      list.push(v);
      step = Math.max(align(v.length, 0x1000), step);
    }
    o += step;
  }
  return list;
}

function sections(b) {
  const list = [];
  for (let pos = 0; pos < b.length;) {
    if (pos + 4 > b.length) fail('cut-off section header');
    let size = u24(b, pos), head = 4;
    if (size === 0xffffff) { size = u32(b, pos + 4); head = 8; }
    const s = { offset: pos, size, head, type: b[pos + 3] };
    if (size < head || pos + size > b.length) fail(`invalid section size at ${hex(pos)}`);
    if (s.type === 2) {
      s.guid = guid(b, pos + head);
      s.body = u16(b, pos + head + 16);
      if (s.body < head + 20 || s.body > size) fail(`invalid section header at ${hex(pos)}`);
    } else s.body = head;
    list.push(s);
    pos = align(pos + size, 4);
  }
  return list;
}

function withSize(head, size) {
  const h = head.slice();
  if (u24(h, 0) === 0xffffff) view(h).setUint32(4, size, true);
  else {
    if (size >= 0xffffff) fail('section grew past its size field');
    h[0] = size; h[1] = size >> 8; h[2] = size >> 16;
  }
  return h;
}

function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

// Walks every section below b. visit(path, type, body) may return a replacement body of the same length.
// Returns the rebuilt bytes, or null when nothing was replaced.
function walkSections(b, path, visit) {
  const out = [];
  let changed = false, at = 0;
  sections(b).forEach((s, i) => {
    const raw = b.subarray(s.offset, s.offset + s.size), body = raw.subarray(s.body), here = `${path}/${i}`;
    let fresh = null;
    if (s.type === 2 && s.guid === LZMA) {
      const plain = decompress(body);
      visit(here, 'unpacked', plain);
      const edited = walkSections(plain, here, visit);
      if (edited) fresh = repack(body, edited);
    } else if (s.type === 0x17) fresh = walkVolume(body, here, visit);
    else {
      fresh = visit(here, s.type === 2 ? s.guid : s.type, body) || null;
      if (fresh && fresh.length !== body.length) fail('replacement changes the length of a section');
    }
    const piece = fresh ? join([withSize(raw.slice(0, s.body), s.body + fresh.length), fresh]) : raw;
    if (fresh) changed = true;
    out.push(new Uint8Array(align(at, 4) - at), piece);      // sections start on 4-byte boundaries
    at = align(at, 4) + piece.length;
  });
  return changed ? join(out) : null;
}

function sealFile(file) {
  const large = file[19] & 1, head = large ? 32 : 24;
  if (large) view(file).setBigUint64(24, BigInt(file.length), true);
  else {
    if (file.length > 0xffffff) fail('file grew past its size field');
    file[20] = file.length; file[21] = file.length >> 8; file[22] = file.length >> 16;
  }
  let sum = 0;
  file[16] = 0;
  for (let i = 0; i < head; i++) if (i !== 17 && i !== 23) sum += file[i];
  file[16] = -sum;
  if (file[19] & 0x40) {
    sum = 0;
    for (let i = head; i < file.length; i++) sum += file[i];
    file[17] = -sum;
  }
  return file;
}

function padFile(size) {
  const f = new Uint8Array(size).fill(0xff);
  f[17] = 0xaa; f[18] = PAD; f[19] = 0;
  return sealFile(f);
}

const DATA_ALIGNMENT = [1, 16, 128, 512, 1024, 4096, 32768, 65536];
const MOVABLE = new Set([2, 5, 7, 9, 10, 12, 13, 14, 15, PAD]);   // found by name and loaded to RAM, never run in place

function movable(b, f) {
  if (f.attrs & 0x04) return false;                                // the vendor marked it as fixed
  if (f.type !== 0x0b) return MOVABLE.has(f.type);
  return sections(b.subarray(f.offset + f.head, f.offset + f.size)).every(s => {
    if (s.type === 2) return s.guid === LZMA;                      // packed, so it runs from RAM
    return s.type !== 0x17 || volumeAt(b, f.offset + f.head + s.offset + s.body).files?.every(x => movable(b, x));
  });
}

/** Puts the rebuilt file in the place of files[index]. Notes in `moved` what had to make room. */
function placeFile(volume, v, index, file, moved) {
  const old = v.files[index], next = v.files[index + 1], out = volume.slice(), stop = old.offset + align(file.length, 8);
  if (next) {
    let limit = next.offset;
    if (stop !== limit && next.type === PAD && erased(volume, next.offset + next.head, next.offset + next.size))
      limit = align(next.offset + next.size, 8);
    const gap = limit - stop;
    if (!gap || gap >= 24) {
      out.fill(0xff, old.offset, limit);
      out.set(file, old.offset);
      if (gap) out.set(padFile(gap), stop);
      return out;
    }
  }
  const rest = v.files.slice(index + 1);
  out.fill(0xff, old.offset);
  if (old.offset + file.length > v.length) fail(`the rebuilt part is ${old.offset + file.length - v.length} bytes too big for its volume`);
  out.set(file, old.offset);
  let at = stop;
  for (const f of rest) {
    if (!movable(volume, f)) fail(`the rebuilt part does not fit, and ${f.guid} behind it must not be moved`);
    if (f.type === PAD) { if (erased(volume, f.offset + f.head, f.offset + f.size)) continue; fail('data in a padding file'); }
    const step = DATA_ALIGNMENT[f.attrs >> 3 & 7];
    let to = at;
    while ((to + f.head) % step || to !== at && to - at < 24) to += 8;
    if (to + f.size > v.length) fail('the rebuilt part and what follows it do not fit into their volume');
    if (to > at) out.set(padFile(to - at), at);
    out.set(volume.subarray(f.offset, f.offset + f.size), to);
    if (to !== f.offset) moved.push({ guid: f.guid, from: f.offset, to });
    at = to + align(f.size, 8);
  }
  return out;
}

const SECTIONED = new Set([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);

function walkVolume(b, path, visit) {
  const v = volumeAt(b);
  for (const [index, f] of (v.files ?? []).entries()) {
    if (f.type === PAD) continue;
    const whole = b.subarray(f.offset, f.offset + f.size), body = whole.subarray(f.head), here = `${path}/${f.guid}`;
    if (!SECTIONED.has(f.type)) { visit(here, 'raw', body); continue; }
    const fresh = walkSections(body, here, visit);
    // Only the Setup program is ever replaced, and there is only one, so the walk can stop here.
    if (fresh) return placeFile(b, v, index, sealFile(join([whole.slice(0, f.head), fresh])), visit.moved);
  }
  return null;
}

/** Lists files with their headers and positions, for the before/after comparison. Files that made room are listed where they were. */
function outline(b, path, out, moved = []) {
  const v = volumeAt(b);
  for (const f of v.files ?? []) if (f.type !== PAD) out.push(`${path} ${moved.find(m => m.guid === f.guid && m.to === f.offset)?.from ?? f.offset} ${f.guid} ${f.type} ${f.attrs}`);
}

// ---- flash descriptor ----

export function regions(b) {
  if (u32(b, 16) !== 0x0ff0a55a) return null;
  const table = (u32(b, 20) >>> 16 & 0xff) << 4, names = ['descriptor', 'BIOS', 'ME', 'GbE'], list = {};
  names.forEach((name, i) => {
    const v = u32(b, table + 4 * i), start = (v & 0x7fff) * 0x1000, end = ((v >>> 16 & 0x7fff) + 1) * 0x1000;
    if (start < end && end <= b.length) list[name] = [start, end];
  });
  return list;
}

// ---- FIT and microcode ----

export function cpuFile(signature) {     // 0x906A4 -> 06-9a-04, the name of Intel's file
  const two = n => n.toString(16).padStart(2, '0');
  const family = (signature >>> 8 & 15) + (signature >>> 20 & 255), model = signature >>> 4 & 15 | signature >>> 12 & 240;
  return `${two(family)}-${two(model)}-${two(signature & 15)}`;
}

function dwordSum(b, from, to) {
  let sum = 0;
  for (let i = from; i < to; i += 4) sum = sum + u32(b, i) >>> 0;
  return sum;
}

export function microcodeAt(b, o) {
  if (o + 48 > b.length || u32(b, o) !== 1 || u32(b, o + 20) !== 1) return null;
  const data = u32(b, o + 28), total = u32(b, o + 32), date = u32(b, o + 8);
  if (!data || data % 4 || total % 1024 || total < data + 48 || o + total > b.length) return null;
  if (dwordSum(b, o, o + data + 48) || dwordSum(b, o, o + total)) return null;
  const signature = u32(b, o + 12), flags = u32(b, o + 24), covers = [[signature, flags]];
  const table = o + 48 + data;
  if (total > data + 48 + 20) {
    const count = u32(b, table);
    if (count > 64 || table + 20 + count * 12 > o + total) return null;
    for (let i = 0; i < count; i++) covers.push([u32(b, table + 20 + 12 * i), u32(b, table + 24 + 12 * i)]);
  }
  const d = date.toString(16).padStart(8, '0');
  return {
    offset: o, revision: u32(b, o + 4), date: `${d.slice(4)}-${d.slice(0, 2)}-${d.slice(2, 4)}`, size: total, signature, flags,
    covers: covers.filter(([s, f], i) => covers.findIndex(c => c[0] === s && c[1] === f) === i),
    bytes: b.subarray(o, o + total),
  };
}

/** All updates in one of Intel's intel-ucode files. */
export function readUpdates(b) {
  const list = [];
  for (let o = 0; o < b.length;) {
    const m = microcodeAt(b, o) ?? fail('this is not an Intel microcode file, or it is damaged');
    list.push(m);
    o += m.size;
  }
  return list.length ? list : fail('the microcode file is empty');
}

function readFits(b) {
  const base = 2 ** 32 - b.length, fits = [];
  // The reset code looks at 4 GiB - 0x40. The backup boot block has its own copy of that pointer further down.
  for (let block = 0; block < b.length / 2; block = block ? block * 2 : 0x10000) {
    const pointer = b.length - 0x40 - block, table = u64(b, pointer) - base;
    if (table < 0 || table % 16 || table + 16 > b.length || !startsWith(b, table, ascii('_FIT_   '))) {
      if (!block) fail('no microcode table (FIT) where the CPU looks for it');
      continue;
    }
    if (fits.some(f => f.table === table)) continue;
    const count = u24(b, table + 8), entries = [];
    if (count < 2 || count > 256 || table + count * 16 > b.length) fail(`invalid microcode table at ${hex(table)}`);
    if (b[table + 14] & 0x80) {
      let sum = 0;
      for (let i = 0; i < count * 16; i++) sum += b[table + i];
      if (sum & 0xff) fail(`microcode table checksum mismatch at ${hex(table)}`);
    }
    for (let i = 1; i < count; i++) {
      const e = table + 16 * i;
      entries.push({ offset: u64(b, e) - base, type: b[e + 14] & 0x7f });
    }
    fits.push({ pointer, table, size: count * 16, entries });
  }
  return fits;
}

function readMicrocode(b, fits, volumes) {
  const starts = [...new Set(fits.flatMap(f => f.entries.filter(e => e.type === 1).map(e => e.offset)))].sort((x, y) => x - y);
  const slots = starts.filter(o => !(o >= 0 && o < b.length && erased(b, o, Math.min(o + 48, b.length)))).map(o => {
    const m = (o >= 0 && microcodeAt(b, o)) || fail(`the microcode table points to ${hex(o)}, but there is no valid microcode`);
    const end = o + m.size, v = volumes.find(v => o >= v.offset && o < v.offset + v.length);
    const file = v?.files?.find(f => o >= f.offset && end <= f.offset + f.size);
    let room = m.size;
    const limit = Math.min(starts.find(s => s > o) ?? Infinity, file ? file.offset + file.size : end);
    while (o + room < limit && b[o + room] === 0xff) room++;
    // Where the area ends with an MPDT record, that record gives the size of one slot.
    const mark = file ? [...occurrences(b.subarray(file.offset, file.offset + file.size), ascii('MPDT'))].pop() : undefined;
    if (mark !== undefined && mark + 16 === file.size) {
      const slot = u32(b, file.offset + mark + 8);
      if (slot >= m.size && slot < 0x100000) room = Math.min(room, slot);
    }
    if (file && file.attrs & 0x40) fail('the microcode sits in a checksummed file, which this tool does not handle');
    return { ...m, room };
  });
  if (!slots.length) fail('the microcode table lists no microcode');
  const loose = [];
  for (let o = 0; o + 48 <= b.length; o += 16) {
    if (u32(b, o) !== 1 || u32(b, o + 20) !== 1) continue;
    const m = microcodeAt(b, o);
    if (!m) continue;
    if (!starts.includes(o)) loose.push(m);
    o += m.size - 16;
  }
  return { slots, loose };
}

function bootGuard(b, fits, volumes) {
  const found = [];
  for (const { entries } of fits) for (const e of entries) {
    if (e.type !== 0x0b && e.type !== 0x0c || e.offset < 0 || e.offset + 8 > b.length) continue;
    if (!erased(b, e.offset, e.offset + 8)) found.push(`${e.type === 0x0b ? 'key' : 'boot policy'} manifest at ${hex(e.offset)}`);
  }
  // The vendor's own checksums of the BIOS. The file is there on many boards, but empty (one section of FF).
  const hashes = volumes.some(v => v.files?.some(f => f.guid === HASHES && !erased(b, f.offset + f.head + 4, f.offset + f.size)));
  return { manifests: [...new Set(found)], hashes };
}

/** MSR 0x13A as printed by rdmsr. Bits 0, 4, 5 and 6: some part of Boot Guard ran on this start. */
export function readGuardRegister(text) {
  const t = text.trim().replace(/^0x/i, '');
  if (!/^[0-9a-f]{1,16}$/i.test(t)) return null;
  return { active: (Number(BigInt('0x' + t) & 0xffffffffn) & 0x71) !== 0 };
}

// ---- Setup menus (IFR opcodes, UEFI specification) ----

const VENDOR_FLAG = 'AmiSetupFormSetVar';
// Conditions on these belong to the Setup program itself. They follow the state of the machine, so they stay.
const CODE_OWNED = new Set(['SystemAccess', 'AMICallback', 'AMITSESetup', 'BootManager', 'Timeout', 'BootOrder',
  'AddBootOption', 'DelBootOption', 'LegacyDev', 'LegacyGroup', 'LegacyDevOrder', 'BootNowCount', 'Shell', 'PlatformLang',
  'PlatformLangCodes', 'DriverManager', 'DriverOrder', 'DynamicPageCount', 'DriverHlthEnable', 'DriverHealthCount',
  'DrvHealthCtrlCnt', 'FixedBootPriorities', 'FixedBootGroup', 'FboSubmenuShow', 'UsbMassDevNum', 'UsbMassDevValid',
  'UsbControllerNum', 'SdioDevConfiguration', 'TerminalPortsEnableVar', 'SecureVarPresent', 'VendorKeys', 'SetupMode',
  'SecureBoot', 'AuditMode', 'DeployedMode', 'AuthVarPreBootPhase', VENDOR_FLAG]);
const QUESTIONS = new Set([0x05, 0x06, 0x07, 0x08, 0x0c, 0x0f, 0x1a, 0x1b, 0x1c, 0x23]);
const CONSTANT = new Set([0x42, 0x43, 0x44, 0x45, 0x46, 0x47, 0x52, 0x53, 0x54, 0x2f, 0x30, 0x31, 0x32, 0x33, 0x34, 0x15, 0x16, 0x17, 0x29]);
const HIDE = 0x0a, GRAY = 0x19, FALSE = 0x47, END = 0x29, LINK = 0x0f;

function walkForms(b, start, length) {
  const end = start + length, ops = [], open = [];
  for (let pos = start + 4; pos < end;) {
    const size = b[pos + 1] & 0x7f, scope = b[pos + 1] >> 7, op = { offset: pos, code: b[pos], size, scope };
    if (size < 2 || pos + size > end) return null;
    if (op.code === END) {
      if (!open.length || b[pos + 1] !== 2) return null;
      ops[open.pop()].close = ops.length;
    } else if (scope) open.push(ops.length);
    ops.push(op);
    pos += size;
  }
  return open.length ? null : ops;
}

function formPackages(b) {
  const list = [];
  for (let i = b.indexOf(0x0e, 4); i > 0; i = b.indexOf(0x0e, i + 1)) {
    if (b[i - 1] !== 2 || !(b[i + 1] & 0x80) || (b[i + 1] & 0x7f) < 24) continue;
    const start = i - 4, length = u24(b, start);
    if (length < 0x40 || start + length > b.length) continue;
    const ops = walkForms(b, start, length);
    if (ops) { list.push({ start, length, ops }); i = start + length - 1; }
  }
  return list;
}

/** The English texts that belong to a form package. They follow it directly; some boards also have a small unrelated table. */
function readStrings(b, pack) {
  let best = new Map();
  for (const at of occurrences(b, ascii('en-US\0'))) {
    const start = at - 46;
    if (start < 0 || b[start + 3] !== 4 || u32(b, start + 4) !== 52 || u32(b, start + 8) !== 52) continue;
    const strings = readTexts(b, start);
    if (start === pack.start + pack.length) return strings;
    if (strings.size > best.size) best = strings;
  }
  return best;
}

function readTexts(b, start) {
  const strings = new Map(), end = start + u24(b, start);
  let pos = start + 52, id = 1;
  const wide = () => { let t = ''; for (; pos + 1 < end && u16(b, pos); pos += 2) t += String.fromCharCode(u16(b, pos)); pos += 2; return t; };
  const narrow = () => { let t = ''; for (; pos < end && b[pos]; pos++) t += String.fromCharCode(b[pos]); pos++; return t; };
  while (pos < end && b[pos]) {
    const type = b[pos++];
    if (type >= 0x10 && type <= 0x17) {
      const read = type < 0x14 ? narrow : wide;
      if (type & 1) pos++;
      let count = 1;
      if (type & 2) { count = u16(b, pos); pos += 2; }
      while (count--) strings.set(id++, read());
    } else if (type === 0x20) { strings.set(id++, strings.get(u16(b, pos)) ?? ''); pos += 2; }
    else if (type === 0x21) { id += u16(b, pos); pos += 2; }
    else if (type === 0x22) id += b[pos++];
    else if (type === 0x30) pos += b[pos + 1] - 1;
    else if (type === 0x31 || type === 0x40) pos += u16(b, pos + 1) - 1;
    else if (type === 0x32) pos += u32(b, pos + 1) - 1;
    else return strings;
  }
  return strings;
}

function readPackage(b, { ops }) {
  const stores = new Map(), questions = new Map(), byOffset = new Map();
  for (const op of ops) {
    const o = op.offset;
    if (op.code >= 0x24 && op.code <= 0x26) {
      const id = u16(b, o + (op.code === 0x24 ? 18 : 2));
      let name = '', i = o + (op.code === 0x24 ? 22 : 26);
      if (op.code === 0x25) name = 'namevalue';
      else while (i < o + op.size && b[i]) name += String.fromCharCode(b[i++]);
      if (!id || stores.has(id)) fail('unexpected variable list in the Setup menus');
      stores.set(id, name);
    } else if (QUESTIONS.has(op.code)) {
      if (op.size < 13) fail('cut-off menu entry');
      const q = { op, id: u16(b, o + 6), prompt: u16(b, o + 2), store: u16(b, o + 8), link: op.code === LINK };
      if (questions.has(q.id)) fail('two menu entries share one number');
      questions.set(q.id, q);
      byOffset.set(o, q);
    }
  }
  return { stores, questions, byOffset };
}

function tested(b, expression, { stores, questions }) {
  const ids = new Set(), asked = new Set();
  let unclear = false;
  for (const op of expression) {
    if ([0x12, 0x13, 0x14, 0x40].includes(op.code)) {
      asked.add(u16(b, op.offset + 2));
      if (op.code === 0x13) asked.add(u16(b, op.offset + 4));
    } else if (op.code === 0x2b) ids.add(u16(b, op.offset + 2));
    else if ([0x41, 0x51, 0x2c].includes(op.code)) unclear = true;
  }
  for (const id of asked) questions.has(id) ? ids.add(questions.get(id).store) : unclear = true;
  for (const id of ids) if (!stores.has(id)) unclear = true;
  return { names: new Set([...ids].map(id => stores.get(id))), unclear };
}

/**
 * The conditions to switch off. Only two kinds are touched:
 *   vendor   "hide if the vendor's flag is set", and nothing else is tested
 *   constant "hide if" a fixed value, so the entry can never be shown whatever the settings are
 * Conditions that depend on other settings or on the hardware are left alone.
 */
function findRules(b, pack, strings) {
  const { ops } = pack, info = readPackage(b, pack), rules = [], forms = [], owners = [];
  const text = id => (strings.get(id) ?? '').trim();
  ops.forEach((op, index) => {
    while (forms.length && forms.at(-1).close === index) forms.pop();
    while (owners.length && owners.at(-1).close === index) owners.pop();
    if (op.scope && info.byOffset.has(op.offset) && op.code !== LINK) owners.push({ close: op.close, q: info.byOffset.get(op.offset) });
    if (op.code === 0x01 && op.scope) forms.push({ close: op.close, title: text(u16(b, op.offset + 4)) });
    if (op.code !== HIDE && op.code !== GRAY) return;
    if (!op.scope || index + 1 >= op.close) fail('menu condition without content');
    const first = ops[index + 1], after = first.scope ? first.close + 1 : index + 2, expression = ops.slice(index + 1, after);
    const span = first.scope ? ops[after - 1].offset - first.offset : first.size;
    if (first.code === FALSE && !first.scope) return;      // already off
    const { names, unclear } = tested(b, expression, info);
    if (unclear || span > 0x7f) return;
    const owner = owners.at(-1)?.q, inside = ops.slice(after, op.close), held = new Set(owner ? [owner.store] : []);
    const shown = inside.map(o => info.byOffset.get(o.offset)).filter(Boolean);
    const options = inside.filter(o => o.code === 0x09).length;
    for (const q of shown) if (!q.link) held.add(q.store);
    for (const id of held) if (!info.stores.has(id) || CODE_OWNED.has(info.stores.get(id))) return;
    let kind = null;
    if (names.size === 1 && names.has(VENDOR_FLAG)) kind = 'vendor';
    else if ((shown.length || options) && !names.size && expression.every(o => CONSTANT.has(o.code))) kind = 'constant';
    if (!kind) return;
    rules.push({
      kind, gray: op.code === GRAY, offset: first.offset, span, scope: first.scope,
      menu: forms.at(-1)?.title ?? '', entries: [...new Set(shown.map(q => text(q.prompt)).filter(Boolean))], options,
    });
  });
  return rules;
}

function readMenus(b) {
  const packs = formPackages(b), texts = new Map(packs.map(p => [p, readStrings(b, p)]));
  if (!packs.length) fail('no Setup menus found in the Setup program');
  const rules = packs.flatMap(p => findRules(b, p, texts.get(p)));
  const vendorFlag = packs.some(p => [...readPackage(b, p).stores.values()].includes(VENDOR_FLAG));
  const prompts = new Set(packs.flatMap(p => [...readPackage(b, p).questions.values()].map(q => (texts.get(p).get(q.prompt) ?? '').trim())));
  return { packs, rules, vendorFlag, prompts };
}

function switchOff(b, rules) {
  const out = b.slice();
  for (const r of rules) {
    out[r.offset] = FALSE;                                  // the first opcode of the condition becomes "FALSE"
    if (r.scope) out[r.offset + 1] = 0x80 | r.span;         // and swallows the rest of the old condition
  }
  return out;
}

/** Reads the edited menus again and compares them statement by statement with the original. */
function checkMenus(before, after, menus) {
  const packs = formPackages(after), at = new Map(menus.rules.map(r => [r.offset, r]));
  if (packs.length !== menus.packs.length) fail('the edited menus do not read back');
  const touched = new Set(menus.rules.flatMap(r => r.scope ? [r.offset, r.offset + 1] : [r.offset]));
  for (let i = 0; i < before.length; i++) if (before[i] !== after[i] && !touched.has(i)) fail(`unexpected change at ${hex(i)} in the Setup program`);
  packs.forEach((p, n) => {
    const old = menus.packs[n];
    if (p.start !== old.start || p.length !== old.length) fail('the edited menus moved');
    let i = 0;
    for (const op of p.ops) {
      const was = old.ops[i];
      if (was?.offset !== op.offset) fail(`menu statement out of place at ${hex(op.offset)}`);
      const r = at.get(op.offset);
      if (!r) { if (was.code !== op.code || was.size !== op.size || was.scope !== op.scope) fail(`menu statement differs at ${hex(op.offset)}`); i++; continue; }
      if (op.code !== FALSE || op.size !== r.span) fail(`condition at ${hex(op.offset)} was not switched off`);
      while (old.ops[i] && old.ops[i].offset < op.offset + op.size) i++;
      at.delete(op.offset);
    }
    if (i !== old.ops.length) fail('the edited menus end too early');
  });
  if (at.size) fail(`${at.size} conditions were not switched off`);
}

// ---- the whole image ----

async function sha256(...parts) {
  const d = await crypto.subtle.digest('SHA-256', join(parts));
  return [...new Uint8Array(d)].map(v => v.toString(16).padStart(2, '0')).join('');
}

// The one BIOS whose modified form has run on a real board. Early boot code without the two microcode slots.
const FLASHED = { name: 'GF1744NP12V11R004', size: 0x1000000, spans: [[0xa70000, 0xd91000], [0xdcb000, 0xe91000], [0xecb000, 0x1000000]],
  hash: 'a6f1f8da88905284a2c4b809c6f3d906d20fc326d177135072c0b54e6b301f2a' };

/** AMI's build record in the boot code: name, ID, four short numbers, date. On some boards the name is only a project code. */
function buildRecord(b) {
  for (const at of occurrences(b, ascii('\xff\xffALASKA'))) {
    const end = at - 7 - 12 - 16 - 1, two = n => String(n).padStart(2, '0');
    let start = end;
    while (start > 0 && end - start < 40 && /[\w.-]/.test(String.fromCharCode(b[start - 1]))) start--;
    if (end - start < 3 || b[end]) continue;
    const [month, day, ...time] = b.subarray(at - 5, at);
    return { name: String.fromCharCode(...b.subarray(start, end)), date: `${two(month)}/${two(day)}/${u16(b, at - 7)} ${time.map(two).join(':')}` };
  }
  return null;
}

function readSetup(b, volumes) {
  let version = null, setup = null, home = null;
  const problems = [];
  for (const v of volumes) {
    if (!v.files) continue;
    try {
      walkVolume(b.subarray(v.offset, v.offset + v.length), hex(v.offset), (path, type, body) => {
        if (type === 'unpacked' && !version) {
          for (const at of occurrences(body, ascii('BIOS Date: '))) {      // 08.00.10 is AMI's placeholder
            const m = /^BIOS Date: (\S+ \S+) Ver: ([\w.-]+)/.exec(String.fromCharCode(...body.subarray(at, at + 120)));
            if (m && m[2] !== '08.00.10') { version = { date: m[1], name: m[2] }; break; }
          }
        }
        if (type === 0x10 && path.includes(SETUP)) {
          if (setup) fail('this image holds more than one Setup program');
          setup = body.slice(); home = v;
        }
      });
    } catch (e) {
      if (setup || !(e instanceof Error)) throw e;
      problems.push(`${hex(v.offset)}: ${e.message}`);
    }
  }
  return { version: version ?? buildRecord(b), setup, home, problems };
}

const attempt = task => { try { return { value: task() }; } catch (e) { return { error: e.message }; } };

export async function analyse(b) {
  if (b.length < 0x800000 || b.length > 0x4000000 || b.length & b.length - 1) fail(`${b.length} bytes is not the size of a flash chip (8, 16, 32 or 64 MiB). Read the whole chip.`);
  const map = regions(b), volumes = flashVolumes(b);
  if (!volumes.length) fail('no UEFI firmware found in this file');
  const fits = attempt(() => readFits(b));
  const microcode = fits.error ? fits : attempt(() => readMicrocode(b, fits.value, volumes));
  const found = attempt(() => readSetup(b, volumes)), setup = found.value ?? {};
  const menus = found.error ? found : setup.setup ? attempt(() => readMenus(setup.setup))
    : { error: 'no AMI Setup program found. This tool only knows AMI Aptio V.' };
  let flashed = false;
  if (b.length === FLASHED.size) flashed = await sha256(...FLASHED.spans.map(([x, y]) => b.subarray(x, y))) === FLASHED.hash;
  return { size: b.length, map, volumes, version: setup.version, fits: fits.value, microcode, menus, setup: setup.setup,
    home: setup.home, guard: fits.value ? bootGuard(b, fits.value, volumes) : null, flashed, sha256: await sha256(b) };
}

/** Two reads of one chip may only differ where the running machine writes: settings and management engine. */
export function compareReads(a, b, { map, volumes }) {
  if (a.length !== b.length) fail('the two reads have different sizes');
  const free = [map?.ME, map?.GbE, ...volumes.filter(v => v.settings).map(v => [v.offset, v.offset + v.length])].filter(Boolean);
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && !free.some(([x, y]) => i >= x && i < y))
    fail(`the two reads differ at ${hex(i)}, in an area that does not change by itself. Check the clip and read again.`);
}

/** The best update in Intel's files for each microcode in the image. */
export function planMicrocode(slots, updates) {
  return slots.map(slot => {
    const fits = updates.filter(u => slot.covers.every(([s, f]) => u.covers.some(([us, uf]) => us === s && (uf & f) === f)));
    const best = fits.reduce((x, y) => !x || y.revision > x.revision ? y : x, null);
    if (!best) return { slot, state: 'none' };
    if (best.revision >= 0x80000000) return { slot, state: 'none' };
    if (best.revision <= slot.revision) return { slot, update: best, state: 'current' };
    return { slot, update: best, state: best.size > slot.room ? 'too big' : 'ready' };
  });
}

function changedRegions(a, b) {
  const list = [];
  for (let o = 0; o < a.length; o += 0x1000) {
    if (same(a.subarray(o, o + 0x1000), b.subarray(o, o + 0x1000))) continue;
    if (list.length && list.at(-1)[1] === o) list.at(-1)[1] += 0x1000; else list.push([o, o + 0x1000]);
  }
  return list;
}

/** Everything outside the declared changes must be identical, at every level. */
function verify(before, after, info, plan, setup, moved) {
  const checks = [], allowed = plan.map(p => [p.slot.offset, p.slot.offset + p.slot.room]);
  const v = info.home;
  if (setup) allowed.push([v.offset + 0x48, v.offset + v.length]);
  for (let i = 0; i < before.length; i++) if (before[i] !== after[i] && !allowed.some(([x, y]) => i >= x && i < y))
    fail(`unexpected change at ${hex(i)}`);
  checks.push('Only the declared areas differ from your dump. Settings, management engine and descriptor are untouched.');

  const fits = readFits(after);
  if (JSON.stringify(fits) !== JSON.stringify(info.fits)) fail('the microcode table changed');
  if (plan.length) {
    const { slots } = readMicrocode(after, fits, flashVolumes(after));
    for (const p of plan) {
      const now = slots.find(s => s.offset === p.slot.offset);
      if (!now || !same(now.bytes, p.update.bytes)) fail(`microcode at ${hex(p.slot.offset)} does not read back`);
      if (!erased(after, now.offset + now.size, now.offset + p.slot.room)) fail(`leftovers behind the microcode at ${hex(now.offset)}`);
    }
    checks.push(`The microcode table still points to all ${slots.length} microcodes, and the ${plan.length} new ones match Intel's file.`);
  }
  if (setup) {
    const read = (image, moves) => {
      const parts = [], layout = [], part = image.subarray(v.offset, v.offset + v.length);
      outline(part, '', layout, moves);
      walkVolume(part, '', (path, type, body) => {
        if (type !== 'unpacked') parts.push([path, type, body]);
        else for (const at of [0, ...sections(body).filter(s => s.type === 0x17).map(s => s.offset + s.head)])
          if (startsWith(body, at + 0x28, ascii('_FVH'))) outline(body.subarray(at), path, layout, moves);
      });
      return { parts, layout };
    };
    const old = read(before, []), now = read(after, moved);
    if (old.parts.length !== now.parts.length || !same(old.layout, now.layout)) fail('the rebuilt volume has a different structure');
    let edited = 0;
    old.parts.forEach(([path, type, body], i) => {
      const [p, t, fresh] = now.parts[i];
      if (p !== path || t !== type) fail(`the rebuilt volume differs at ${path}`);
      if (type === 0x10 && path.includes(SETUP)) { if (!same(fresh, setup)) fail('the Setup program does not read back'); edited++; }
      else if (!same(body, fresh)) fail(`unexpected change in ${path}`);
    });
    if (edited !== 1) fail('the Setup program is missing from the rebuilt volume');
    checks.push(`All ${old.parts.length - 1} other parts of the unpacked volume are identical, and all checksums are valid. ${moved.length
      ? `${moved.length} moved by a few bytes to make room (${moved.map(m => m.guid).join(', ')}).` : 'None of them moved.'}`);
    checkMenus(info.setup, setup, info.menus.value);
    checks.push(`In the Setup program only the ${info.menus.value.rules.length} listed conditions changed.`);
  }
  return checks;
}

/**
 * second:  another read of the same chip
 * updates: microcode from Intel's files, or [] to leave the microcode
 * menus:   true to show the hidden menus
 */
export async function build(b, { second, updates = [], menus = false, guard }, progress = () => {}) {
  progress('Reading the dump');
  const info = await analyse(b);
  if (!info.map?.BIOS || info.map.BIOS[1] !== b.length) fail('this is not a full read of the chip');
  if (!second) fail('a second read of the chip is needed');
  compareReads(b, second, info);
  if (info.guard?.manifests.length) fail('this BIOS is signed for Intel Boot Guard. A modified one would probably not start.');
  if (info.guard?.hashes) fail('this BIOS holds checksums of itself. This tool does not know if they are checked at start.');
  if (!guard) fail('the Boot Guard register is needed');
  if (guard.active) fail('Intel Boot Guard is active on this machine. A modified BIOS would probably not start.');

  const image = b.slice(), moved = [];
  let plan = [], setup = null;
  if (updates.length) {
    if (info.microcode.error) fail(info.microcode.error);
    const all = planMicrocode(info.microcode.value.slots, updates), big = all.find(p => p.state === 'too big');
    if (big) fail(`the new microcode needs ${big.update.size} bytes, but its place has only ${big.slot.room}`);
    plan = all.filter(p => p.state === 'ready');
    const wanted = new Set(plan.flatMap(p => p.slot.covers.map(c => c[0])));
    if (info.microcode.value.loose.some(m => m.covers.some(c => wanted.has(c[0])))) fail('this image holds another copy of the microcode outside the table');
    if (!plan.length && !menus) fail('the image already has this microcode or a newer one');
    for (const { slot, update } of plan) {
      image.fill(0xff, slot.offset, slot.offset + slot.room);
      image.set(update.bytes, slot.offset);
    }
  }
  if (menus) {
    if (info.menus.error) fail(info.menus.error);
    if (!info.menus.value.rules.length) fail('no hidden menus of the kind this tool can show');
    setup = switchOff(info.setup, info.menus.value.rules);
    progress('Packing the menus');
    const v = info.home;
    const visit = (path, type) => type === 0x10 && path.includes(SETUP) ? setup : null;
    visit.moved = moved;
    const rebuilt = walkVolume(image.subarray(v.offset, v.offset + v.length), '', visit);
    image.set(rebuilt, v.offset);
  }
  if (!plan.length && !setup) fail('nothing to change');
  progress('Checking the result');
  const checks = verify(b, image, info, plan, setup, moved), changed = changedRegions(b, image);
  return {
    image, checks, regions: changed, plan, moved, info, sha256: await sha256(image),
    layout: changed.map(([x, y], i) => `${x.toString(16).padStart(8, '0')}:${(y - 1).toString(16).padStart(8, '0')} r${i}\n`).join(''),
  };
}
