import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { createSettingsStore } from './create-settings-store.ts';
import { DaemonError } from './daemon-error.ts';
import { openDatabase } from './open-database.ts';

const defaults = {
  reposDir: '/home/flux/repos',
  defaultHarness: 'claude' as const,
  notifyOnAsk: true,
  notifyOnIdle: true,
  notifyOnDone: true,
  contextHighTokens: 150_000,
  contextRedTokens: 300_000,
};

test('returns the defaults until something is set, then the stored values survive a reopen', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'flux-repos-'));
  const db = openDatabase(':memory:');
  const store = createSettingsStore({ db, reposDir: defaults.reposDir });
  expect(store.get()).toEqual(defaults);
  expect(store.set({ notifyOnIdle: false, reposDir: dir })).toEqual({
    ...defaults,
    notifyOnIdle: false,
    reposDir: dir,
  });
  const reopened = createSettingsStore({ db, reposDir: '/elsewhere' });
  expect(reopened.get()).toEqual({ ...defaults, notifyOnIdle: false, reposDir: dir });
  expect(reopened.set({}).defaultHarness).toBe('claude');
});

test('reposDir is resolved and must be a directory; check refuses what set would', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'flux-repos-'));
  const store = createSettingsStore({ db: openDatabase(':memory:'), reposDir: '/r' });
  expect(store.set({ reposDir: `${dir}/` }).reposDir).toBe(dir);
  expect(store.set({ reposDir: `${dir}/sub/..` }).reposDir).toBe(dir);
  expect(() => store.set({ reposDir: join(dir, 'missing') })).toThrow('not a directory');
  expect(() => {
    store.check({ reposDir: join(dir, 'missing') });
  }).toThrow(DaemonError);
  expect(() => {
    store.check({ reposDir: 'repos' });
  }).toThrow('absolute');
  store.check({ reposDir: dir, notifyOnAsk: false });
  expect(store.get().reposDir).toBe(dir);
});

// ADR 0042 § 20: high at least 50k, red above high and at least 120k, each judged against the
// stored value of the one the patch leaves out; nothing is written when refused.
test('context thresholds have floors and red stays above high, against the stored other', () => {
  const store = createSettingsStore({ db: openDatabase(':memory:'), reposDir: '/r' });
  expect(store.set({ contextHighTokens: 200_000, contextRedTokens: 400_000 })).toMatchObject({
    contextHighTokens: 200_000,
    contextRedTokens: 400_000,
  });
  expect(() => store.set({ contextHighTokens: 49_999 })).toThrow('at least 50000');
  expect(() => store.set({ contextRedTokens: 119_999 })).toThrow('at least 120000');
  // 120k red is fine alone, but not under the stored 200k high.
  expect(() => {
    store.check({ contextRedTokens: 150_000 });
  }).toThrow('above contextHighTokens');
  expect(() => store.set({ contextHighTokens: 400_000 })).toThrow('above contextHighTokens');
  store.check({ contextHighTokens: 50_000, contextRedTokens: 120_000 });
  expect(store.get().contextHighTokens).toBe(200_000);
});

test('refuses a relative repos directory and ignores an unreadable stored row', () => {
  const db = openDatabase(':memory:');
  const store = createSettingsStore({ db, reposDir: defaults.reposDir });
  expect(() => store.set({ reposDir: 'repos' })).toThrow(DaemonError);
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('flux', ?)").run('not json');
  expect(store.get()).toEqual(defaults);
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('flux', ?)").run('{"x":1}');
  expect(store.get()).toEqual(defaults);
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('flux', ?)").run(
    '{"defaultHarness":"gpt"}',
  );
  expect(store.get()).toEqual(defaults);
});

test('saved agents round-trip whole and survive a reopen; a bad row reads as none', () => {
  const db = openDatabase(':memory:');
  const store = createSettingsStore({ db, reposDir: defaults.reposDir });
  expect(store.getAgents()).toEqual([]);
  const agents = [
    { name: 'reviewer', harness: 'claude' as const, model: 'opus', effort: 'high', role: 'terse' },
    { name: 'writer', role: 'be kind' },
  ];
  store.setAgents(agents);
  const reopened = createSettingsStore({ db, reposDir: '/elsewhere' });
  expect(reopened.getAgents()).toEqual(agents);
  // A patch replaces the whole list.
  reopened.setAgents([{ name: 'solo' }]);
  expect(reopened.getAgents()).toEqual([{ name: 'solo' }]);
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('agents', ?)").run('not json');
  expect(store.getAgents()).toEqual([]);
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('agents', ?)").run(
    '[{"name":"a"},{"name":"a"}]',
  );
  expect(store.getAgents()).toEqual([]);
});

test('seedDefaults adds the Help Agent once, never duplicates, and survives a reopen', () => {
  const db = openDatabase(':memory:');
  const store = createSettingsStore({ db, reposDir: defaults.reposDir });
  store.seedDefaults();
  expect(store.getAgents()).toEqual([
    {
      name: 'Help',
      harness: 'claude',
      role: expect.stringContaining('flux help agent'),
      tools: { mode: 'deny', list: ['Bash', 'Edit', 'Write'] },
    },
  ]);
  // A second init does not duplicate, and the seeded Agent survives a reopen.
  store.seedDefaults();
  expect(store.getAgents()).toHaveLength(1);
  expect(createSettingsStore({ db, reposDir: '/elsewhere' }).getAgents()).toHaveLength(1);
});

test('seedDefaults never clobbers an operator Help, and never resurrects a deleted one', () => {
  const db = openDatabase(':memory:');
  const store = createSettingsStore({ db, reposDir: defaults.reposDir });
  // An operator's own Help (or edited Help) present before first init is kept as-is.
  store.setAgents([{ name: 'Help', role: 'mine' }]);
  store.seedDefaults();
  expect(store.getAgents()).toEqual([{ name: 'Help', role: 'mine' }]);

  // Once seeding has run, deleting Help keeps it gone: the marker stops it being re-added.
  const fresh = createSettingsStore({ db: openDatabase(':memory:'), reposDir: defaults.reposDir });
  fresh.seedDefaults();
  fresh.setAgents([]);
  fresh.seedDefaults();
  expect(fresh.getAgents()).toEqual([]);
});
