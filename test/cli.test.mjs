import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateGate } from '../tools/desk-check/gate.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const node = (file, args) => spawnSync(process.execPath, [join(root, file), ...args], { cwd: root, encoding: 'utf8' });
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const write = (file, data) => writeFileSync(file, JSON.stringify(data));
const project = JSON.parse(readFileSync(join(root, 'desk/project.json')));

test('simulated merge goes through the actual gate decision, checker CLI and final verdict', () => {
  const dir = mkdtempSync(join(root, '.desk-layout-'));
  try {
    const slot = 'layouts/t004.json';
    const base = join(dir, 'base');
    const existing = join(base, 'layouts');
    const specs = join(base, 'desk/items');
    mkdirSync(existing, { recursive: true });
    mkdirSync(specs, { recursive: true });
    write(join(base, 'desk/legacy.json'), {});
    cpSync(join(root, 'sets'), join(base, 'sets'), { recursive: true });
    const item = JSON.parse(readFileSync(join(root, 'desk/items/t004.json')));
    const itemFile = join(specs, 't004.json');
    const seed = JSON.parse(readFileSync(join(root, 'layouts/t001.json')));
    const data = { ...seed, id: 't004' };
    const bytes = Buffer.from(JSON.stringify(data));
    const gate = evaluateGate({
      project, nameStatus: `A\0${slot}\0`, title: 't004',
      git: { entryAt: () => ({ mode: '100644', type: 'blob', oid: 'fake' }), existsOnBase: () => false, size: () => bytes.length, read: () => bytes },
    });
    assert.equal(gate.ok, true, gate.reason);
    const submission = join(dir, 'submission.json');
    const gateFile = join(dir, 'gate.json');
    const metadata = { path: gate.path, kind: gate.kind, item_id: gate.itemId, file: 'submission.json', bytes: bytes.length, sha256: sha(bytes) };
    writeFileSync(submission, gate.bytes);
    write(gateFile, metadata);
    write(itemFile, item);
    const args = ['--gate', gateFile, '--out', dir, '--existing', existing, '--specs', specs];
    const checker = () => node('tools/desk-check/layout.mjs', args);
    const final = () => node('tools/desk-check/final.mjs', ['--out', dir, '--stage', 'layout']);
    const good = checker();
    assert.equal(good.status, 0, good.stdout + good.stderr);
    assert.match(good.stdout, /^ACCEPTED: t004 \(length 15, width 6, 6 pieces\)$/m);
    assert.equal(final().status, 0);

    // The candidate cannot widen its limits. A base target below 15 is decisive.
    write(itemFile, { ...item, spec: { ...item.spec, target_length: 14 } });
    write(join(dir, 't004.json'), { ...item, spec: { ...item.spec, target_length: 512 } });
    assert.match(checker().stdout, /^REJECTED: used length 15.*target 14/m);
    assert.equal(final().status, 1);
    write(itemFile, item);

    for (const invalid of [
      { ...metadata, kind: 'unknown' }, { ...metadata, item_id: '../t004' },
      { ...metadata, file: '../submission.json' }, { ...metadata, sha256: 'wrong' },
      { kind: 'remove', item_id: 't004', path: 'layouts/t005.json' },
    ]) {
      write(gateFile, invalid);
      assert.equal(checker().status, 1, JSON.stringify(invalid));
      assert.equal(final().status, 1);
    }
    write(gateFile, metadata);

    for (const [blob, reason] of [
      [Buffer.alloc(0), /empty/], [Buffer.from([0xc3, 0x28]), /UTF-8/],
      [Buffer.from([0xef, 0xbb, 0xbf]), /order mark/], [Buffer.from('{"x":\0}'), /NUL/],
      [Buffer.alloc(4097, 32), /4096/],
    ]) {
      writeFileSync(submission, blob);
      write(gateFile, { ...metadata, bytes: blob.length, sha256: sha(blob) });
      const bad = checker();
      assert.equal(bad.status, 1);
      assert.match(bad.stdout, reason);
    }
    writeFileSync(submission, bytes);
    write(gateFile, metadata);

    cpSync(join(root, 'desk/items/t001.json'), join(specs, 't001.json'));
    write(join(existing, 't001.json'), seed);
    assert.match(checker().stdout, /copy of layouts\/t001\.json/);
    write(join(existing, 't001.json'), {});
    assert.match(checker().stdout, /base layout t001.json is invalid/);
    rmSync(join(existing, 't001.json'));
    write(itemFile, { ...item, spec: { ...item.spec, set: '../bench' } });
    assert.match(checker().stdout, /invalid base item limits/);
    rmSync(itemFile);
    assert.match(checker().stdout, /missing or invalid base item/);

    const removal = evaluateGate({
      project, nameStatus: `D\0${slot}\0`, git: { existsOnBase: () => true, entryAt: () => null },
      pr: { authorId: String(project.desk_bot_id), headRepo: 'loopfunder/tight-fit', baseRepo: 'loopfunder/tight-fit', headRef: 'desk/remove-t004-deadbeef' },
    });
    assert.equal(removal.ok, true, removal.reason);
    rmSync(submission);
    write(gateFile, { kind: removal.kind, path: removal.path, item_id: removal.itemId });
    const removed = node('tools/desk-check/layout.mjs', ['--gate', gateFile, '--out', dir]);
    assert.equal(removed.status, 0, removed.stdout + removed.stderr);
    assert.match(removed.stdout, /^ACCEPTED: removal of layouts\/t004.json by the desk/m);
    assert.equal(final().status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('local checks read the same dimensions and require a slot path', () => {
  const good = node('tools/desk-check/local.mjs', ['layouts/t003.json']);
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /^ACCEPTED: t003 \(length 102, width 10, 24 pieces\)$/m);
  const bad = node('tools/desk-check/local.mjs', ['desk/items/t003.json']);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /protected/);
});

test('the final CLI requires an explicit stage and a verdict naming that stage', t => {
  const dir = mkdtempSync(join(root,'.desk-layout-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  for (const verdict of [{accepted:true,item_id:'t004'},{accepted:true,stage:'layout',item_id:'t004'}]) {
    write(join(dir,'verdict.json'),verdict);
    assert.equal(node('tools/desk-check/final.mjs',['--out',dir]).status,1);
    assert.equal(node('tools/desk-check/final.mjs',['--out',dir,'--stage','layout']).status,verdict.stage ? 0 : 1);
  }
});
