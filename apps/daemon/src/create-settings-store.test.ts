import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { createSettingsStore } from './create-settings-store.ts';
import { DaemonError } from './daemon-error.ts';
import { helpAgentSpec } from './help-agent-spec.ts';
import { openDatabase } from './open-database.ts';

const defaults = {
  reposDir: '/home/flux/repos',
  defaultHarness: 'claude' as const,
  notifyOnAsk: true,
  // Progress is not pushed by default (ADR 0060 § 3.4).
  notifyOnIdle: false,
  notifyOnDone: false,
  contextHighTokens: 150_000,
  contextRedTokens: 300_000,
  contextDenyTokens: 200_000,
  quietHours: null,
  mutedUntil: null,
  activeWindowMinutes: 10,
  pushDelayMinutes: 15,
  sharedFolder: '/home/flux/.flux/files',
};

test('returns the defaults until something is set, then the stored values survive a reopen', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'flux-repos-'));
  const db = openDatabase(':memory:');
  const store = createSettingsStore({
    db,
    reposDir: defaults.reposDir,
    sharedFolder: defaults.sharedFolder,
  });
  expect(store.get()).toEqual(defaults);
  expect(store.set({ notifyOnIdle: true, reposDir: dir })).toEqual({
    ...defaults,
    notifyOnIdle: true,
    reposDir: dir,
  });
  const reopened = createSettingsStore({ db, reposDir: '/elsewhere', sharedFolder: '/x' });
  expect(reopened.get()).toEqual({ ...defaults, notifyOnIdle: true, reposDir: dir });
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
  expect(
    store.set({
      contextHighTokens: 200_000,
      contextRedTokens: 400_000,
      contextDenyTokens: 250_000,
    }),
  ).toMatchObject({
    contextHighTokens: 200_000,
    contextRedTokens: 400_000,
    contextDenyTokens: 250_000,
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

// ADR 0063 § 6.5: a set deny mark need only be above high, judged against the stored high; it is
// not tied to red, and a refused patch writes nothing. An unset one follows amber and red.
test('the deny mark stays above high, against the stored high, and survives a reopen', () => {
  const db = openDatabase(':memory:');
  const store = createSettingsStore({ db, reposDir: '/r' });
  expect(() => store.set({ contextDenyTokens: 150_000 })).toThrow(
    'contextDenyTokens must be above contextHighTokens',
  );
  expect(store.get().contextDenyTokens).toBe(200_000);
  // Below red is fine: the guard's mark is independent of the levels.
  expect(store.set({ contextHighTokens: 60_000, contextDenyTokens: 61_000 })).toMatchObject({
    contextDenyTokens: 61_000,
    contextRedTokens: 300_000,
  });
  const row = (key: string): unknown =>
    JSON.parse(String(db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.['value']));
  // In a row of its own, so a rolled-back daemon still reads the thresholds row.
  expect(row('compaction_deny')).toEqual({ contextDenyTokens: 61_000 });
  expect(row('context_thresholds')).toEqual({
    contextHighTokens: 60_000,
    contextRedTokens: 300_000,
  });
  expect(createSettingsStore({ db, reposDir: '/r' }).get().contextDenyTokens).toBe(61_000);
  expect(() => store.set({ contextHighTokens: 61_000 })).toThrow('contextDenyTokens');
});

// A box whose amber was at or above 200k before the guard came keeps saving its settings: the
// unset mark sits at red, moves with it, and is not stored by a save that only sends it back.
test('an unset deny mark follows amber and red, and is never stored by a save', () => {
  const db = openDatabase(':memory:');
  const store = createSettingsStore({ db, reposDir: '/r' });
  store.set({ contextHighTokens: 300_000, contextRedTokens: 400_000 });
  expect(store.get().contextDenyTokens).toBe(400_000);
  store.set({ notifyOnDone: true, contextDenyTokens: 400_000 });
  store.set({ contextHighTokens: 100_000 });
  expect(store.get().contextDenyTokens).toBe(200_000);
  expect(
    db.prepare('SELECT value FROM settings WHERE key = ?').get('compaction_deny'),
  ).toBeUndefined();
});

// A daemon from before the thresholds rejects a `flux` row with keys it does not know and falls
// back to the defaults for everything, so a rollback must find that row in the shape it wrote.
test('a row an older daemon wrote still loads, and saving thresholds leaves it in that shape', () => {
  const db = openDatabase(':memory:');
  const older =
    '{"reposDir":"/old","defaultHarness":"pi","notifyOnAsk":false,"notifyOnIdle":true,"notifyOnDone":true}';
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('flux', ?)").run(older);
  const store = createSettingsStore({
    db,
    reposDir: defaults.reposDir,
    sharedFolder: defaults.sharedFolder,
  });
  // Its saved `true` progress toggles are kept over the new defaults (ADR 0060, Consequences).
  expect(store.get()).toEqual({
    ...defaults,
    reposDir: '/old',
    defaultHarness: 'pi',
    notifyOnAsk: false,
    notifyOnIdle: true,
    notifyOnDone: true,
  });
  store.set({ contextHighTokens: 100_000, contextRedTokens: 200_000, notifyOnDone: false });
  const row = (key: string): unknown =>
    JSON.parse(String(db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.['value']));
  expect(row('flux')).toEqual({
    reposDir: '/old',
    defaultHarness: 'pi',
    notifyOnAsk: false,
    notifyOnIdle: true,
    notifyOnDone: false,
  });
  expect(row('context_thresholds')).toEqual({
    contextHighTokens: 100_000,
    contextRedTokens: 200_000,
  });
  expect(createSettingsStore({ db, reposDir: '/r' }).get()).toMatchObject({
    contextHighTokens: 100_000,
    contextRedTokens: 200_000,
    notifyOnDone: false,
  });
  // An unreadable thresholds row reads as the defaults, the other settings untouched.
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('context_thresholds', ?)").run(
    '[]',
  );
  expect(store.get()).toMatchObject({ contextHighTokens: 150_000, notifyOnDone: false });
});

test('refuses a relative repos directory and ignores an unreadable stored row', () => {
  const db = openDatabase(':memory:');
  const store = createSettingsStore({
    db,
    reposDir: defaults.reposDir,
    sharedFolder: defaults.sharedFolder,
  });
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
  const store = createSettingsStore({
    db,
    reposDir: defaults.reposDir,
    sharedFolder: defaults.sharedFolder,
  });
  expect(store.getAgents()).toEqual([]);
  const agents = [
    { name: 'reviewer', harness: 'claude' as const, model: 'opus', effort: 'high', role: 'terse' },
    { name: 'writer', role: 'be kind' },
  ];
  store.setAgents(agents);
  const reopened = createSettingsStore({ db, reposDir: '/elsewhere', sharedFolder: '/x' });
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

test('chain agents round-trip in their own row; a bad row reads as none (ADR 0042 § 1)', () => {
  const db = openDatabase(':memory:');
  const store = createSettingsStore({
    db,
    reposDir: defaults.reposDir,
    sharedFolder: defaults.sharedFolder,
  });
  expect(store.getChainAgents()).toEqual([]);
  store.setChainAgents(['marshal', 'general']);
  expect(createSettingsStore({ db, reposDir: '/x' }).getChainAgents()).toEqual([
    'marshal',
    'general',
  ]);
  for (const bad of ['not json', '["a","a"]', '{}']) {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('chain_agents', ?)").run(bad);
    expect(store.getChainAgents()).toEqual([]);
  }
});

test('seedDefaults adds the Help Agent once, never duplicates, and survives a reopen', () => {
  const db = openDatabase(':memory:');
  const store = createSettingsStore({
    db,
    reposDir: defaults.reposDir,
    sharedFolder: defaults.sharedFolder,
  });
  store.seedDefaults();
  expect(store.getAgents()).toEqual([
    {
      name: 'Help',
      harness: 'claude',
      role: expect.stringContaining('Read the Flux manual'),
      tools: { mode: 'deny', list: ['Bash', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'] },
    },
  ]);
  // A second init does not duplicate, and the seeded Agent survives a reopen.
  store.seedDefaults();
  expect(store.getAgents()).toHaveLength(1);
  expect(createSettingsStore({ db, reposDir: '/elsewhere' }).getAgents()).toHaveLength(1);
});

test('seedDefaults never clobbers an operator Help, and never resurrects a deleted one', () => {
  const db = openDatabase(':memory:');
  const store = createSettingsStore({
    db,
    reposDir: defaults.reposDir,
    sharedFolder: defaults.sharedFolder,
  });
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

// ADR 0042 § 20: a saved Help Agent still on the old seed's deny list gets MultiEdit and
// NotebookEdit at start, so it is read-only and a nudge sequence skips its notes turn; one the
// operator edited is judged as it stands.
test('seedDefaults upgrades a Help Agent still on the old deny list, and only that', () => {
  const db = openDatabase(':memory:');
  const store = createSettingsStore({
    db,
    reposDir: defaults.reposDir,
    sharedFolder: defaults.sharedFolder,
  });
  store.seedDefaults();
  const old = { mode: 'deny' as const, list: ['Write', 'Bash', 'Edit'] };
  const edited = { mode: 'deny' as const, list: ['Bash', 'Edit'] };
  store.setAgents([
    { name: 'Help', harness: 'claude', tools: old },
    { name: 'Other', tools: old },
  ]);
  store.seedDefaults();
  expect(store.getAgents()).toEqual([
    {
      name: 'Help',
      harness: 'claude',
      tools: { mode: 'deny', list: ['Bash', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'] },
    },
    { name: 'Other', tools: old },
  ]);
  store.setAgents([{ name: 'Help', tools: edited }]);
  store.seedDefaults();
  expect(store.getAgents()).toEqual([{ name: 'Help', tools: edited }]);
});

// ADR 0063 § 10: a saved Help Agent still on the seeded role that named flux_help gets the role
// that reads the manual file instead; a role the operator wrote is kept.
const oldHelpRole =
  "You are the flux help agent. Answer the operator's natural-language questions about flux " +
  'plainly and briefly. Use the flux_help tool to look things up in the manual rather than ' +
  "guessing. If the flux_help tool doesn't cover the question, consult the project's public " +
  'repository at https://github.com/Musqet-Rich/flux — use WebFetch to read a specific file or ' +
  'page there, and WebSearch only to find where something lives — then answer plainly. You ' +
  'cannot change their machine.';

test('seedDefaults upgrades a Help Agent still on the old seeded role, and only that', () => {
  const db = openDatabase(':memory:');
  const store = createSettingsStore({
    db,
    reposDir: defaults.reposDir,
    sharedFolder: defaults.sharedFolder,
  });
  store.seedDefaults();
  store.setAgents([
    { name: 'Help', harness: 'claude', role: oldHelpRole, tools: helpAgentSpec.tools },
    { name: 'Other', role: oldHelpRole },
  ]);
  store.seedDefaults();
  expect(store.getAgents()).toEqual([
    { name: 'Help', harness: 'claude', role: helpAgentSpec.role, tools: helpAgentSpec.tools },
    { name: 'Other', role: oldHelpRole },
  ]);
  expect(helpAgentSpec.role).not.toContain('flux_help');
  store.setAgents([{ name: 'Help', role: 'mine' }]);
  store.seedDefaults();
  expect(store.getAgents()).toEqual([{ name: 'Help', role: 'mine' }]);
});

// ADR 0060 § 3: the quiet-push settings live in a row of their own, so the `flux` row keeps the
// shape an older daemon reads, and null clears quiet hours or a mute rather than keeping them.
test('quiet-push settings survive a reopen in their own row, and null clears them', () => {
  const db = openDatabase(':memory:');
  const store = createSettingsStore({ db, reposDir: '/r' });
  const quiet = {
    quietHours: { from: '22:00', to: '07:00' },
    mutedUntil: '2026-12-12T12:00:00.000Z',
    activeWindowMinutes: 0,
    pushDelayMinutes: 120,
  };
  expect(store.set(quiet)).toMatchObject(quiet);
  expect(createSettingsStore({ db, reposDir: '/r' }).get()).toMatchObject(quiet);
  const row = db.prepare("SELECT value FROM settings WHERE key = 'flux'").get()?.['value'];
  expect(JSON.parse(String(row))).not.toHaveProperty('quietHours');
  expect(store.set({ notifyOnAsk: false })).toMatchObject(quiet);
  expect(store.set({ quietHours: null, mutedUntil: null })).toMatchObject({
    quietHours: null,
    mutedUntil: null,
    activeWindowMinutes: 0,
  });
});

// ADR 0063 § 9: the shared folder defaults to the given path, is stored in a row of its own, is
// resolved and must be absolute, and need not exist yet; a file in its place is refused.
test('the shared folder is absolute, normalised, need not exist, and is not a file', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'flux-shared-'));
  const db = openDatabase(':memory:');
  const store = createSettingsStore({ db, reposDir: '/r', sharedFolder: '/home/f/.flux/files' });
  expect(store.get().sharedFolder).toBe('/home/f/.flux/files');
  expect(store.set({ sharedFolder: `${dir}/later/../files/` }).sharedFolder).toBe(`${dir}/files`);
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('shared_folder');
  expect(JSON.parse(String(row?.['value']))).toEqual({ sharedFolder: `${dir}/files` });
  expect(createSettingsStore({ db, reposDir: '/r' }).get().sharedFolder).toBe(`${dir}/files`);
  expect(() => store.set({ sharedFolder: 'files' })).toThrow('absolute');
  await writeFile(join(dir, 'plain'), 'x');
  expect(() => {
    store.check({ sharedFolder: join(dir, 'plain') });
  }).toThrow('not a directory');
  expect(createSettingsStore({ db: openDatabase(':memory:'), reposDir: '/r' }).get()).toMatchObject(
    { sharedFolder: expect.stringMatching(/\/\.flux\/files$/u) },
  );
});
