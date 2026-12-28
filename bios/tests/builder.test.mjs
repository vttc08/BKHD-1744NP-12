// Tests for the web builder (docs/bios-builder). No dump is shipped, so give your own:
//
//   FWB_TEST_IMAGES     full chip reads or vendor images, separated by ; (only these are needed for most tests)
//   FWB_TEST_MICROCODE  Intel's file for a CPU in those images
//
//   node --test bios/tests/builder.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import test from 'node:test';
import { analyse, build, compareReads, flashVolumes, planMicrocode, readGuardRegister, readUpdates } from '../../docs/bios-builder/firmware.js';
import { decompress, repack } from '../../docs/bios-builder/lzma.js';

const load = path => new Uint8Array(readFileSync(path));
const images = (process.env.FWB_TEST_IMAGES ?? '').split(';').filter(Boolean);
const microcode = process.env.FWB_TEST_MICROCODE && load(process.env.FWB_TEST_MICROCODE);
const off = readGuardRegister('0x1000000000');
const equal = (a, b) => assert.ok(Buffer.from(a.buffer, a.byteOffset, a.length).equals(Buffer.from(b.buffer, b.byteOffset, b.length)));
const edit = (b, at, value) => { const c = b.slice(); c[at] = value ?? c[at] ^ 0xff; return c; };

test('Boot Guard register', () => {
  assert.equal(readGuardRegister('1000000000').active, false);
  assert.equal(readGuardRegister('0x0000006800000000').active, false);
  for (const bit of [0, 4, 5, 6]) assert.equal(readGuardRegister((0x100000000n | 1n << BigInt(bit)).toString(16)).active, true);
  assert.equal(readGuardRegister('rdmsr: not found'), null);
});

test('refuses what is not a flash image', async () => {
  await assert.rejects(analyse(new Uint8Array(1000)), /not the size of a flash chip/);
  await assert.rejects(analyse(new Uint8Array(0x1000000)), /no UEFI firmware/);
  assert.throws(() => readUpdates(new Uint8Array(4096)), /not an Intel microcode file/);
});

for (const path of images) test(basename(path), { concurrency: false }, async t => {
  const b = load(path), info = await analyse(b), updates = microcode ? readUpdates(microcode) : [];
  const slots = info.microcode.value?.slots ?? [], plan = planMicrocode(slots, updates).filter(p => p.state === 'ready');
  const base = { second: b, guard: off };

  await t.test('unchanged data packs to the identical stream', () => {
    const f = info.home.files[0], start = f.offset + f.head, stream = b.slice(start + 24, f.offset + f.size);
    equal(repack(stream, decompress(stream)), stream);
  });

  await t.test('names the BIOS and its menus', () => {
    assert.ok(info.version && info.version.name !== '08.00.10');
    assert.ok(info.menus.value.prompts.size > 1000);
    assert.ok(info.menus.value.prompts.has('Package C State Limit'));
  });

  await t.test('refuses to build without the safety inputs', async () => {
    await assert.rejects(build(b, { menus: true, guard: off }), /second read/);
    await assert.rejects(build(b, { menus: true, second: b }), /Boot Guard/);
    await assert.rejects(build(b, { menus: true, second: b, guard: { active: true } }), /Boot Guard is active/);
    await assert.rejects(build(b, { ...base }), /nothing to change/);
  });

  await t.test('compares two reads', () => {
    const nvram = info.volumes.find(v => v.settings);
    compareReads(b, edit(b, nvram.offset + 0x200), info);
    compareReads(b, edit(b, info.map.ME[0] + 0x5000), info);
    assert.throws(() => compareReads(b, edit(b, info.home.offset + 0x500), info), /differ at/);
    assert.throws(() => compareReads(b, edit(b, 0x100), info), /differ at/);
  });

  await t.test('refuses damaged images', async () => {
    const fit = info.fits[0];
    assert.match((await analyse(edit(b, fit.table))).microcode.error, /FIT/);
    assert.match((await analyse(edit(b, slots[0].offset + 100))).microcode.error, /no valid microcode/);
    assert.ok((await analyse(edit(b, info.home.files[0].offset + 0x8000))).menus.error);
  });

  if (plan.length) await t.test('microcode only', async () => {
    const r = await build(b, { ...base, updates });
    const again = await analyse(r.image);
    for (const p of plan) assert.equal(again.microcode.value.slots.find(s => s.offset === p.slot.offset).revision, p.update.revision);
    const expected = b.slice();
    for (const p of plan) { expected.fill(0xff, p.slot.offset, p.slot.offset + p.slot.room); expected.set(p.update.bytes, p.slot.offset); }
    equal(r.image, expected);
    await assert.rejects(build(r.image, { second: r.image, guard: off, updates }), /already has/);
  });

  await t.test('microcode and menus', async () => {
    const r = await build(b, { ...base, updates: plan.length ? updates : [], menus: true });
    const again = await analyse(r.image);
    // Only conditions that were one plain opcode count as off when read again; the others stay a scoped FALSE.
    assert.ok(again.menus.value.rules.length < info.menus.value.rules.length);
    assert.equal(again.version.name, info.version.name);
    assert.equal(flashVolumes(r.image).length, info.volumes.length);
    assert.equal(r.layout.trim().split('\n').length, r.regions.length);
  });
});
