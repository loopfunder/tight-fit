// End-to-end gate runs against real git repositories built in a temp folder,
// the way CI uses it: a merge commit whose first parent is base, a name-status
// listing written to a file, and the gate CLI reading the repository as data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const GATE = join(dirname(fileURLToPath(import.meta.url)), '..', 'gate.mjs');
const LAYOUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'layout.mjs');
const FINAL = join(dirname(fileURLToPath(import.meta.url)), '..', 'final.mjs');

const skipGit = process.env.TIGHT_FIT_NO_GIT === '1'
  ? 'disabled for the no-Git workspace'
  : spawnSync('git', ['--version']).status !== 0 && 'git not installed';

const project = {
  slug: 'test-project',
  check_name: 'desk-check',
  slots: [{ pattern: '^layouts/(?<item>t(?:00[1-9]|0[12][0-9]|03[0-3]))\\.json$', item_id: '{item}', max_bytes: 4096 }],
  protected: ['tools/**', '.github/**', 'desk/**', 'package.json'],
};

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const readSeed = (name) => JSON.parse(readFileSync(join(ROOT, 'layouts', name), 'utf8'));
const BASE_LAYOUT = readSeed('t001.json');
const GOOD_LAYOUT = readSeed('t002.json');

function makeRepo(prChange, proj = project) {
  const root = mkdtempSync(join(tmpdir(), 'desk-gate-'));
  const repo = join(root, 'repo');
  mkdirSync(repo);
  const env = {
    ...process.env,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.invalid',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.invalid',
  };
  const git = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
  git('init', '-q', '-b', 'main', '--template=');
  mkdirSync(join(repo, 'layouts'));
  writeFileSync(join(repo, 'layouts', 't001.json'), JSON.stringify(BASE_LAYOUT));
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  git('checkout', '-q', '-b', 'pr');
  prChange(repo, git);
  git('add', '-A');
  git('commit', '-q', '-m', 'pr');
  git('checkout', '-q', '--detach', 'main');
  git('merge', '-q', '--no-ff', '-m', 'merge', 'pr');
  const scratch = join(root, 'scratch');
  mkdirSync(scratch);
  writeFileSync(join(scratch, 'name-status.z'), execFileSync('git', ['diff', '--name-status', '-z', '--no-renames', 'HEAD^1', 'HEAD'], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] }));
  writeFileSync(join(root, 'project.json'), JSON.stringify(proj));
  return { root, repo, scratch };
}

function runGate({ root, repo, scratch }, title, facts = {}) {
  const r = spawnSync(process.execPath, [GATE, '--repo', join(repo, '.git'), '--name-status', join(scratch, 'name-status.z'), '--project', join(root, 'project.json'), '--out', scratch], {
    env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR ?? tmpdir(), HOME: root, ...(title === undefined ? {} : { PR_TITLE: title }), ...facts },
    encoding: 'utf8',
  });
  return r;
}

// The two steps after the gate, as the workflow runs them: the layout step only
// when the gate passed, the verdict step always.
function runRest({ root, scratch }, gateStatus, { existing } = {}) {
  const opts = { env: { PATH: process.env.PATH }, encoding: 'utf8' };
  const baseLayouts = join(root, 'base-layouts');
  const baseSpecs = join(ROOT, 'desk', 'items');
  mkdirSync(baseLayouts, { recursive: true });
  for (const [name, text] of Object.entries(existing ?? { 't001.json': JSON.stringify(BASE_LAYOUT) })) {
    writeFileSync(join(baseLayouts, name), text);
  }
  const layout =
    gateStatus === 0
      ? spawnSync(process.execPath, [LAYOUT, '--gate', join(scratch, 'gate.json'), '--existing', baseLayouts, '--specs', baseSpecs, '--out', scratch], opts)
      : null;
  const final = spawnSync(process.execPath, [FINAL, '--out', scratch, '--stage', 'layout'], opts);
  return { layout, final };
}

test('real git: a single added layout passes gate and is extracted as data', { skip: skipGit }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'layouts', 't002.json'), '{"id":"t002"}'));
  try {
    const r = runGate(ctx, 't002');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^GATE OK: layouts\/t002\.json -> t002/m);
    assert.equal(readFileSync(join(ctx.scratch, 'submission.json'), 'utf8'), '{"id":"t002"}');
    const gate = JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8'));
    assert.equal(gate.item_id, 't002');
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a symlink in the slot is rejected', { skip: skipGit }, () => {
  const ctx = makeRepo((repo) => symlinkSync('/etc/passwd', join(repo, 'layouts', 't002.json')));
  try {
    const r = runGate(ctx, 't002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*regular file/m);
    assert.equal(existsSync(join(ctx.scratch, 'submission.json')), false);
    const v = JSON.parse(readFileSync(join(ctx.scratch, 'verdict.json'), 'utf8'));
    assert.equal(v.accepted, false);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: modifying an existing layout is rejected', { skip: skipGit }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'layouts', 't001.json'), '{"id":"t001","x":1}'));
  try {
    const r = runGate(ctx, 't001');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*must be added/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a file name with a command substitution is rejected and nothing runs', { skip: skipGit }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'layouts', '$(touch PWNED).json'), '{}'));
  try {
    const r = runGate(ctx, 't002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*path/m);
    assert.equal(existsSync(join(ctx.root, 'PWNED')), false);
    assert.equal(existsSync(join(ctx.scratch, 'PWNED')), false);
    assert.equal(r.stdout.trim().split('\n').filter((l) => l.startsWith('REJECTED')).length, 1);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: two files are rejected', { skip: skipGit }, () => {
  const ctx = makeRepo((repo) => {
    writeFileSync(join(repo, 'layouts', 't002.json'), '{}');
    writeFileSync(join(repo, 'package.json'), '{}');
  });
  try {
    const r = runGate(ctx, 't002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*exactly one file/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('gate CLI fails closed when the title is missing', { skip: skipGit }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'layouts', 't002.json'), '{}'));
  try {
    const r = runGate(ctx, undefined);
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: /m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

// Removals by the desk.
const DESK_BOT_ID = '363262555';
const withBot = { ...project, desk_bot_id: Number(DESK_BOT_ID) };
const deskEnv = () => ({ PR_AUTHOR_ID: DESK_BOT_ID, PR_HEAD_REPO: 'loopfunder/tight-fit', PR_BASE_REPO: 'loopfunder/tight-fit', PR_HEAD_REF: 'desk/remove-t001-0a1b2c3d' });
const removeK001 = (repo) => rmSync(join(repo, 'layouts', 't001.json'));

test('real git: a removal by the desk is accepted end to end (gate, layout step, verdict)', { skip: skipGit }, () => {
  const ctx = makeRepo(removeK001, withBot);
  try {
    const r = runGate(ctx, 'remove t001', deskEnv());
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^GATE OK: removal of layouts\/t001\.json -> t001$/m);
    const gate = JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8'));
    assert.equal(gate.kind, 'remove');
    assert.equal(gate.path, 'layouts/t001.json');
    assert.equal(gate.item_id, 't001');
    assert.equal(gate.file, undefined, 'nothing is extracted for a removal');
    assert.equal(existsSync(join(ctx.scratch, 'submission.json')), false);
    const { layout, final } = runRest(ctx, r.status);
    assert.equal(layout.status, 0, layout.stdout + layout.stderr);
    assert.match(layout.stdout, /^ACCEPTED: removal of layouts\/t001\.json by the desk$/m);
    const v = JSON.parse(readFileSync(join(ctx.scratch, 'verdict.json'), 'utf8'));
    assert.deepEqual([v.stage, v.accepted, v.kind], ['layout', true, 'remove']);
    assert.equal(final.status, 0, final.stdout + final.stderr);
    assert.match(final.stdout, /^ACCEPTED: t001$/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a removal fails the check when any one condition fails', { skip: skipGit }, () => {
  const cases = [
    ['wrong author id', withBot, { PR_AUTHOR_ID: '1' }, /author/],
    ['missing desk_bot_id', project, {}, /desk_bot_id/],
    ['a fork as head', withBot, { PR_HEAD_REPO: 'mallory/tight-fit' }, /head repository/],
    ['a branch not starting with desk/remove-', withBot, { PR_HEAD_REF: 'remove-t001' }, /branch/],
    ['facts missing from env', withBot, { PR_AUTHOR_ID: undefined, PR_HEAD_REPO: undefined, PR_BASE_REPO: undefined, PR_HEAD_REF: undefined }, /author/],
    ['a malformed author id', withBot, { PR_AUTHOR_ID: `${DESK_BOT_ID}\n::error::forged` }, /author/],
    ['a malformed branch', withBot, { PR_HEAD_REF: 'desk/remove-$(touch PWNED)' }, /branch/],
  ];
  for (const [name, proj, override, reason] of cases) {
    const ctx = makeRepo(removeK001, proj);
    try {
      const env = { ...deskEnv(), ...override };
      for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
      const r = runGate(ctx, 't001', env);
      assert.notEqual(r.status, 0, name);
      assert.match(r.stdout, reason, name);
      assert.equal(r.stdout.trim().split('\n').filter((l) => l.startsWith('REJECTED')).length, 1, name);
      assert.ok(!/^::/m.test(r.stdout), `${name}: no workflow command can be started from the output`);
      assert.equal(existsSync(join(ctx.scratch, 'gate.json')), false, name);
      assert.equal(existsSync(join(ctx.root, 'PWNED')), false);
      const { final } = runRest(ctx, r.status);
      assert.notEqual(final.status, 0, name);
      assert.match(final.stdout, /^REJECTED: /m);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: two deleted files, a deleted non-slot file, and a delete plus an add are rejected', { skip: skipGit }, () => {
  const cases = [
    ['two deleted files', (repo) => (writeFileSync(join(repo, 'layouts', 't002.json'), '{}'), null), (repo) => (rmSync(join(repo, 'layouts', 't001.json')), rmSync(join(repo, 'layouts', 't002.json'))), /exactly one file/],
    ['a deleted file outside a slot', (repo) => writeFileSync(join(repo, 'NOTES.md'), 'x'), (repo) => rmSync(join(repo, 'NOTES.md')), /not a slot/],
    ['a delete plus an add', null, (repo) => (rmSync(join(repo, 'layouts', 't001.json')), writeFileSync(join(repo, 'layouts', 't002.json'), '{}')), /exactly one file/],
  ];
  for (const [name, extraBase, change, reason] of cases) {
    const ctx = makeRepo((repo, git) => {
      if (extraBase) {
        extraBase(repo);
        git('add', '-A');
        git('commit', '-q', '-m', 'more base');
        git('checkout', '-q', 'main');
        git('merge', '-q', '--ff-only', 'pr');
        git('checkout', '-q', 'pr');
      }
      change(repo);
    }, withBot);
    try {
      const r = runGate(ctx, 't001', deskEnv());
      assert.notEqual(r.status, 0, name);
      assert.match(r.stdout, reason, name);
      const { final } = runRest(ctx, r.status);
      assert.notEqual(final.status, 0, name);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: an ordinary added layout passes end to end (gate, layout check, final)', { skip: skipGit }, () => {
  const text = JSON.stringify(GOOD_LAYOUT);
  for (const facts of [{}, deskEnv(), { PR_AUTHOR_ID: 'junk', PR_HEAD_REPO: 'mallory/fork', PR_BASE_REPO: '', PR_HEAD_REF: 'main' }]) {
    const ctx = makeRepo((repo) => writeFileSync(join(repo, 'layouts', 't002.json'), text), withBot);
    try {
      const r = runGate(ctx, 't002', facts);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /^GATE OK: layouts\/t002\.json -> t002/m);
      assert.equal(JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8')).kind, 'add');
      const rest = runRest(ctx, r.status);
      assert.equal(rest.layout.status, 0, rest.layout.stdout + rest.layout.stderr);
      assert.match(rest.layout.stdout, /^ACCEPTED: t002 \(length 41, width 8, 12 pieces\)$/m);
      assert.equal(rest.final.status, 0, rest.final.stdout + rest.final.stderr);
      assert.match(rest.final.stdout, /^ACCEPTED: t002$/m);
      // and the title rule still applies
      const bad = runGate(ctx, 't003', facts);
      assert.notEqual(bad.status, 0);
      assert.match(bad.stdout, /title/);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: a mirrored copy of a merged layout passes the gate but fails the check', { skip: skipGit }, () => {
  const original = BASE_LAYOUT;
  const readSet = JSON.parse(readFileSync(join(ROOT, 'sets', 'bench.json'), 'utf8')).pieces;
  const copy = { ...original, id: 't004', title: 'Renamed layout' };
  copy.placements = original.placements.map((p) => {
    const vertices = readSet.find((shape) => shape.id === p.piece).vertices;
    const heights = vertices.map(([x, y]) => p.turn % 180 === 0 ? y : x);
    return { ...p, flip: !p.flip, turn: (180 - p.turn + 360) % 360, y: 6 - p.y - (Math.max(...heights) - Math.min(...heights)) };
  });
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'layouts', 't004.json'), JSON.stringify(copy)));
  try {
    const r = runGate(ctx, 't004');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const { layout, final } = runRest(ctx, r.status, { existing: { 't001.json': JSON.stringify(original) } });
    assert.notEqual(layout.status, 0, layout.stdout);
    assert.match(layout.stdout, /^REJECTED: .*layouts\/t001\.json/m);
    assert.notEqual(final.status, 0);
    assert.match(final.stdout, /^REJECTED: .*layouts\/t001\.json/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('the layout step refuses a gate.json of an unknown kind', () => {
  const root = mkdtempSync(join(ROOT, '.desk-layout-'));
  try {
    for (const gate of [{ kind: 'weird', item_id: 't001' }, { kind: 'remove', item_id: 't001' }, { kind: 'remove', path: 'layouts/t001.json' }]) {
      writeFileSync(join(root, 'gate.json'), JSON.stringify(gate));
      const r = spawnSync(process.execPath, [LAYOUT, '--gate', join(root, 'gate.json'), '--out', root], { env: { PATH: process.env.PATH }, encoding: 'utf8' });
      assert.notEqual(r.status, 0, JSON.stringify(gate));
      assert.match(r.stdout, /^REJECTED: /m);
      assert.equal(JSON.parse(readFileSync(join(root, 'verdict.json'), 'utf8')).accepted, false);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
