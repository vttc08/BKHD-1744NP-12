// Tests for scripts/biosmod.mjs. No dump is shipped, so give your own:
//   FWB_TEST_IMAGES="read1.bin;other.bin" FWB_TEST_MICROCODE=folder-with-intel-files node --test skills/bios-mod/biosmod.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('scripts/biosmod.mjs', import.meta.url));
const run = (...args) => { const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' }); return { ok: r.status === 0, text: r.stdout + r.stderr }; };
const refuses = (why, ...args) => { const r = run(...args); assert.equal(r.ok, false, r.text); assert.match(r.text, why); };
const images = (process.env.FWB_TEST_IMAGES ?? '').split(';').filter(Boolean), folder = process.env.FWB_TEST_MICROCODE;

test('says what is missing', () => {
  refuses(/usage/);
  refuses(/does not exist/, 'info', 'no-such-file');
  refuses(/--out/, 'build', 'a', 'b');
});

for (const image of images) test(basename(image), t => {
  const dir = mkdtempSync(join(tmpdir(), 'biosmod-')), at = name => join(dir, name);
  t.after(() => rmSync(dir, { recursive: true }));
  copyFileSync(image, at('1.bin')); copyFileSync(image, at('2.bin'));
  const made = (...more) => ['build', at('1.bin'), at('2.bin'), '--out', at('out'), ...more], off = ['--guard', '1000000000'];

  assert.match(run('compare', at('1.bin'), at('2.bin')).text, /identical/);
  refuses(/same file/, 'compare', at('1.bin'), at('1.bin'));
  const me = readFileSync(image); me[0x5000] ^= 0xff; writeFileSync(at('me.bin'), me);
  const other = run('compare', at('1.bin'), at('me.bin'));
  assert.ok(other.ok, other.text); assert.match(other.text, /1 bytes differ[^]*0x5000-0x5000 management engine[^]*must be identical/);
  const bad = readFileSync(image); bad[bad.length - 0x1000] ^= 0xff; writeFileSync(at('bad.bin'), bad);
  refuses(/differ at/, 'compare', at('1.bin'), at('bad.bin'));
  refuses(/differ at/, 'build', at('1.bin'), at('bad.bin'), '--out', at('out'), ...off, '--menus');
  refuses(/--guard is missing/, ...made('--menus'));
  refuses(/not a value from rdmsr/, ...made('--menus', '--guard', 'probably off'));
  refuses(/Boot Guard is active/, ...made('--menus', '--guard', '100000001'));
  refuses(/nothing to do/, ...made(...off));
  assert.equal(existsSync(at('out')), false, 'a refusal must not leave files');

  const cpu = /for (06-\S\S-\S\S)/.exec(run('info', image).text)[1], files = folder ? readdirSync(folder) : [];
  const change = ['--menus'];
  if (files.length) {
    const file = files.find(f => run(...made(...off, '--microcode', join(folder, f), '--cpu', cpu)).ok);
    assert.match(run('info', join(folder, files[0])).text, /Update +0x/);
    assert.ok(file, `no microcode file in ${folder} for ${cpu}`);
    rmSync(at('out'), { recursive: true });
    change.push('--microcode', join(folder, file), '--cpu', cpu);
    refuses(/no microcode for 06-01-01/, ...made(...off, '--microcode', join(folder, file), '--cpu', '06-01-01'));
    for (const other of files.filter(f => f !== file)) refuses(/has nothing for/, ...made(...off, '--microcode', join(folder, other), '--cpu', cpu));
  }
  const r = run(...made(...off, ...change));
  assert.ok(r.ok, r.text);
  assert.equal(readFileSync(at('out/bios.bin')).length, readFileSync(image).length);
  refuses(/already exists/, ...made(...off, ...change));
  if (process.env.KEEP) copyFileSync(at('out/bios.bin'), join(process.env.KEEP, basename(image)));
});
