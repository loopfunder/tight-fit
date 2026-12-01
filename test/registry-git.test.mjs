// The layout list credits the commit that added each file as it exists now. A
// layout can be removed by the desk and later added again by someone else; the
// credit must follow the most recent addition, not the first one ever.
// The index builder verifies every layout against its base item.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addedBy, authorFrom, buildLayoutsIndex, parseLog } from '../tools/registry/build-layouts-index.mjs';

const skipGit = process.env.TIGHT_FIT_NO_GIT === '1'
  ? 'disabled for the no-Git workspace'
  : spawnSync('git', ['--version']).status !== 0 && 'git not installed';

function makeRepo() {
  const root = mkdtempSync(join(tmpdir(), 'registry-git-'));
  const repo = join(root, 'repo');
  mkdirSync(join(repo, 'layouts'), { recursive: true });
  const git = (email, name, date, ...args) =>
    execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: repo,
      env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      stdio: ['ignore', 'pipe', 'pipe'],
    }).toString();
  git('t@example.invalid', 't', '2026-01-01T00:00:00Z', 'init', '-q', '-b', 'main', '--template=');
  return { root, repo, git };
}

const ALICE = '11+alice@users.noreply.github.com';
const BOB = '22+bob@users.noreply.github.com';
const DESK = '363262555+loopfunder-desk[bot]@users.noreply.github.com';

test('the index validates layouts from their base item and preserves good entries and attribution', () => {
  const seed = (name) => readFileSync(new URL(`../layouts/${name}.json`, import.meta.url), 'utf8');
  const first = seed('t001');
  const restamped = JSON.stringify({ ...JSON.parse(first), id: 't004', title: 'A restamped copy' });
  const { index, skipped } = buildLayoutsIndex([
    { file: 't002.json', text: seed('t002'), email: BOB },
    { file: 't001.json', text: first, email: ALICE },
    { file: 't004.json', text: restamped, email: BOB },
    { file: 't005.json', text: '{not json', email: ALICE },
  ]);
  assert.equal(index.version, 1);
  assert.equal(index.generated_by, 'tools/registry/build-layouts-index.mjs');
  assert.deepEqual(index.layouts.map(({ id, author, width, length, pieces }) => [id, author, width, length, pieces]), [
    ['t001', 'alice', 6, 15, 6],
    ['t002', 'bob', 8, 41, 12],
  ]);
  assert.equal(index.layouts[0].title, 'The First Cut');
  assert.equal(index.layouts[0].polygons.length, 6);
  assert.deepEqual(skipped.map(({ file }) => file), ['t004.json', 't005.json']);
  assert.match(skipped[0].reason, /copy/);
  assert.match(skipped[1].reason, /JSON/);
});

test('authorFrom honours Builder: ~name only from the desk App', () => {
  assert.equal(authorFrom({ email: DESK, name: 'loopfunder-desk[bot]', message: 't004 (#1)\n\nBuilder: ~carol' }), '~carol');
  assert.equal(authorFrom({ email: ALICE, name: 'Alice', message: 't004 (#1)\n\nBuilder: ~carol' }), 'alice');
});

test('real git: a layout removed by the desk and added again is credited to the newest adder', { skip: skipGit }, () => {
  const { root, repo, git } = makeRepo();
  try {
    const commit = (email, name, date, msg) => (git(email, name, date, 'add', '-A'), git(email, name, date, 'commit', '-q', '-m', msg));
    writeFileSync(join(repo, 'layouts', 't004.json'), '{"id":"t004","v":1}');
    commit(ALICE, 'Alice', '2026-02-01T00:00:00Z', 't004 (#1)');
    assert.equal(authorFrom(addedBy('t004.json', repo)), 'alice');

    rmSync(join(repo, 'layouts', 't004.json'));
    commit(DESK, 'loopfunder-desk[bot]', '2026-03-01T00:00:00Z', 'Remove t004 (#2)');
    writeFileSync(join(repo, 'layouts', 't004.json'), '{"id":"t004","v":2}');
    // Credit follows history, not dates: a re-adding commit with an earlier date is still the newest addition.
    commit(BOB, 'Bob', '2026-01-15T00:00:00Z', 't004 (#3)');
    assert.equal(authorFrom(addedBy('t004.json', repo)), 'bob');

    rmSync(join(repo, 'layouts', 't004.json'));
    commit(DESK, 'loopfunder-desk[bot]', '2026-04-01T00:00:00Z', 'Remove t004 (#4)');
    writeFileSync(join(repo, 'layouts', 't004.json'), '{"id":"t004","v":3}');
    commit(DESK, 'loopfunder-desk[bot]', '2026-05-01T00:00:00Z', 't004 (#5)\n\nBuilder: ~carol');
    assert.equal(authorFrom(addedBy('t004.json', repo)), '~carol');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('real git: a layout never removed keeps its only adder, and a missing file gives no author', { skip: skipGit }, () => {
  const { root, repo, git } = makeRepo();
  try {
    writeFileSync(join(repo, 'layouts', 't004.json'), '{}');
    git(ALICE, 'Alice', '2026-02-01T00:00:00Z', 'add', '-A');
    git(ALICE, 'Alice', '2026-02-01T00:00:00Z', 'commit', '-q', '-m', 't004 (#1)');
    writeFileSync(join(repo, 'layouts', 't004.json'), '{"edited":true}');
    git(BOB, 'Bob', '2026-03-01T00:00:00Z', 'commit', '-q', '-am', 'edit t004');
    assert.equal(authorFrom(addedBy('t004.json', repo)), 'alice', 'an edit is not an addition');
    assert.deepEqual(addedBy('t099.json', repo), {});
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('adding-commit parser uses the newest topological record and handles empty history', () => {
  const newest = `${DESK}\0loopfunder-desk[bot]\0t004\n\nBuilder: ~carol\x1e`;
  const older = `${ALICE}\0Alice\0t004\x1e`;
  assert.equal(authorFrom(parseLog(`${newest}\n${older}\n`)), '~carol');
  assert.deepEqual(parseLog(''), {});
});
