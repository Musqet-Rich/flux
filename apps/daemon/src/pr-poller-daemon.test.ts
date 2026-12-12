import type { FluxEvent, PrChanged } from '@flux/protocol';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';

import { contextTrackerHarness } from '../test/context-tracker-harness.ts';
import { DaemonError } from './daemon-error.ts';
import { prPollerDaemon } from './pr-poller-daemon.ts';
import { prWakeStore } from './pr-wake-store.ts';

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
  const { prPoller } = prPollerDaemon(
    { db, log, sessions, prWakeStore: prWakeStore(db) },
    await fakeGh(),
  );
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
  ]);
  expect(log.prHistory('s1').filter((e) => e.type === 'pr.changed')).toEqual(emitted);
  expect(prPoller.cache.refs().map((ref) => ref.number)).toEqual([299]);
});

test('a device sink that throws after the row is logged does not make the poller log it again', async () => {
  const { db, log, sessions } = contextTrackerHarness();
  const { prPoller } = prPollerDaemon(
    { db, log, sessions, prWakeStore: prWakeStore(db) },
    await fakeGh(),
  );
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
