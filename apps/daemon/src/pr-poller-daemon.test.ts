import type { FluxEvent, PrChanged } from '@flux/protocol';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';

import { contextTrackerHarness } from '../test/context-tracker-harness.ts';
import { DaemonError } from './daemon-error.ts';
import { prPollerDaemon } from './pr-poller-daemon.ts';

// The poller as the daemon runs it (ADR 0045), end to end below the timer: the real git service
// runs a fake `gh` (the process boundary) that answers with the captured batch, and what the
// poller logs reaches the emitter the composition root connects.

const answer = join(import.meta.dirname, '../test/fixtures/github/pr-batch.json');
const prs = [104, 147, 145, 148, 143, 299];

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const fakeGh = async (): Promise<NodeJS.ProcessEnv> => {
  const root = await mkdtemp(join(tmpdir(), 'flux-poller-'));
  roots.push(root);
  const bin = join(root, 'bin');
  await mkdir(bin);
  await writeFile(join(bin, 'gh'), `#!/bin/sh\ncat "$FLUX_FAKE_GH_ANSWER"\n`);
  await chmod(join(bin, 'gh'), 0o755);
  return { PATH: `${bin}:${process.env['PATH'] ?? ''}`, FLUX_FAKE_GH_ANSWER: answer };
};

test("a published PR's changes reach the session's log and the devices", async () => {
  const { db, log, sessions } = contextTrackerHarness();
  const { prPoller } = prPollerDaemon({ db, log, sessions }, await fakeGh());
  const emitted: FluxEvent[] = [];
  prPoller.connect((event) => {
    emitted.push(event);
  });
  prPoller.start();
  for (const n of prs) {
    const url = `https://github.com/Acme-Acme/flux/pull/${n}`;
    const payload = {
      provider: 'github',
      url,
      repo: 'Acme-Acme/flux',
      identifier: `${n}`,
      action: 'created',
    };
    prPoller.observe(log.append('s1', { type: 'pr.published', payload }));
  }
  await prPoller.tick();
  prPoller.stop();
  const told = emitted.map((e) => {
    const { number, change } = e.payload as PrChanged;
    return [e.session, e.type, number, change];
  });
  expect(told).toEqual([
    ['s1', 'pr.changed', 104, 'checks_failed'],
    ['s1', 'pr.changed', 104, 'closed'],
    ['s1', 'pr.changed', 147, 'checks_passed'],
    ['s1', 'pr.changed', 147, 'merged'],
    ['s1', 'pr.changed', 145, 'checks_passed'],
    ['s1', 'pr.changed', 145, 'merged'],
    ['s1', 'pr.changed', 148, 'checks_passed'],
    ['s1', 'pr.changed', 148, 'merged'],
    ['s1', 'pr.changed', 143, 'checks_passed'],
    ['s1', 'pr.changed', 143, 'merged'],
    ['s1', 'pr.changed', 299, 'checks_passed'],
    ['s1', 'pr.changed', 299, 'merged'],
  ]);
  expect(log.prHistory('s1').filter((e) => e.type === 'pr.changed')).toEqual(emitted);
  // Every PR in the capture has closed or merged, so none is watched any longer.
  expect(prPoller.cache.refs()).toEqual([]);
});

test('a device sink that throws after the row is logged does not make the poller log it again', async () => {
  const { db, log, sessions } = contextTrackerHarness();
  const { prPoller } = prPollerDaemon({ db, log, sessions }, await fakeGh());
  prPoller.connect(() => {
    throw new DaemonError('internal', 'broadcast failed');
  });
  prPoller.start();
  const payload = {
    provider: 'github',
    url: 'https://github.com/Acme-Acme/flux/pull/104',
    repo: 'Acme-Acme/flux',
    identifier: '104',
    action: 'created',
  };
  prPoller.observe(log.append('s1', { type: 'pr.published', payload }));
  await prPoller.tick();
  await prPoller.tick();
  prPoller.stop();
  const changes = log.prHistory('s1').filter((e) => e.type === 'pr.changed');
  expect(changes.map((e) => (e.payload as PrChanged).change)).toEqual(['checks_failed', 'closed']);
});

// A v1 daemon's `pr_wake` table, as it was.
const wakeTable = `CREATE TABLE pr_wake (session TEXT NOT NULL, pr TEXT NOT NULL,
  repo TEXT NOT NULL, number INTEGER NOT NULL, until TEXT NOT NULL, sha TEXT, started INTEGER NOT
  NULL, deadline INTEGER NOT NULL, PRIMARY KEY (session, pr))`;

// ADR 0063 slice 11: a v1 daemon's background PR waits (`pr_wake`) become subscriptions on the
// first start, and the table goes; a row naming no PR is skipped.
test("the first start keeps an older daemon's background PR waits as subscriptions", async () => {
  const { db, log, sessions } = contextTrackerHarness();
  db.exec(wakeTable);
  db.exec(`INSERT INTO pr_wake VALUES ('s1', 'acme-acme/flux#104', 'Acme-Acme/flux', 104, 'checks',
    NULL, 1, 2), ('s1', 'x', 'not a repo', 1, 'merged', NULL, 1, 2)`);
  let changed = 0;
  const attention = {
    treeChanged: () => {
      changed += 1;
    },
  };
  const { prPoller } = prPollerDaemon({ db, log, sessions, attention }, await fakeGh());
  prPoller.start();
  prPoller.stop();
  const ref = { owner: 'Acme-Acme', name: 'flux', number: 104 };
  expect(prPoller.cache.owners(ref).map(([session]) => session)).toEqual(['s1']);
  expect(db.prepare("SELECT name FROM sqlite_schema WHERE name = 'pr_wake'").get()).toBeUndefined();
  await Promise.resolve();
  expect(changed).toBe(1);
});

// The usual v1 case: the waiting session had asked about the PR more than a day before, so the
// first poll would expire it; the upgrade, run before that poll, asks again and stamps it now. An
// archived session's wait, and one on a PR its log already says merged, become no subscription.
test('an upgraded wait renews an old ask; an archived session or a merged PR gets none', async () => {
  const { db, log, sessions } = contextTrackerHarness();
  const env = await fakeGh();
  const before = prPollerDaemon({ db, log, sessions }, env).prPoller;
  before.start();
  before.watch('s1', { owner: 'Acme-Acme', name: 'flux', number: 299 });
  before.stop();
  const old = '2020-01-01T00:00:00.000Z';
  db.prepare('UPDATE pr_watch SET asked = ?').run(old);
  const url = 'https://github.com/Acme-Acme/flux/pull/147';
  const merged = { repo: 'Acme-Acme/flux', number: 147, url, change: 'merged', headSha: 'abc' };
  log.append('s1', { type: 'pr.changed', payload: merged });
  sessions.setArchived('s2', true);
  db.exec(wakeTable);
  db.exec(`INSERT INTO pr_wake VALUES
    ('s1', 'acme-acme/flux#299', 'Acme-Acme/flux', 299, 'review', NULL, 1, 2),
    ('s1', 'acme-acme/flux#147', 'Acme-Acme/flux', 147, 'merged', NULL, 1, 2),
    ('s2', 'acme-acme/flux#299', 'Acme-Acme/flux', 299, 'review', NULL, 1, 2)`);
  const { prPoller } = prPollerDaemon({ db, log, sessions }, env);
  prPoller.start();
  prPoller.stop();
  const rows = db.prepare('SELECT session, number, asked FROM pr_watch').all();
  expect(rows).toEqual([{ session: 's1', number: 299, asked: expect.any(String) }]);
  expect(Date.parse(String(rows[0]?.['asked']))).toBeGreaterThan(Date.parse(old));
});

test('a start with no older waits changes nothing', async () => {
  const { db, log, sessions } = contextTrackerHarness();
  const { prPoller } = prPollerDaemon({ db, log, sessions }, await fakeGh());
  prPoller.start();
  prPoller.stop();
  expect(prPoller.cache.refs()).toEqual([]);
});
