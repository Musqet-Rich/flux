import type { FluxSettings } from '@flux/protocol';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';

import { contextTrackerHarness } from '../test/context-tracker-harness.ts';
import { createCommentStore } from './create-comment-store.ts';
import { createHeldStore } from './create-held-store.ts';
import { selfUpdateMarker } from './self-update-marker.ts';
import { settleOrphans } from './settle-orphans.ts';

// A daemon start with writes a nudge sequence held (ADR 0042 § 20, amending ADR 0017): after a
// self-update they are kept for the supervisors to deliver; after any other start each is dropped
// and one `restarted` push names them.

// The push is "needs you" (ADR 0060 § 1): only `notifyOnAsk` gates it.
const toggles = (on: boolean): FluxSettings => ({
  reposDir: '/r',
  defaultHarness: 'claude',
  notifyOnAsk: on,
  notifyOnIdle: true,
  notifyOnDone: true,
});

const now = new Date('2026-11-30T10:00:00Z');

interface Push {
  session: string;
  type: string;
  summary: string;
}

const setup = (on = true) => {
  const h = contextTrackerHarness();
  const held = createHeldStore(h.db);
  const pushes: Push[] = [];
  const dataDir = mkdtempSync(join(tmpdir(), 'flux-settle-'));
  held.hold('s1', { seq: 1, sender: { kind: 'operator' }, kind: 'write', prompt: 'a', files: [] });
  held.hold('s1', {
    seq: 2,
    sender: { kind: 'manager', manager: 's2' },
    kind: 'write',
    prompt: 'b',
    files: [],
  });
  held.setSequence('s1', { phase: 'compact', landed: false });
  held.hold('s2', { seq: 1, sender: { kind: 'other' }, kind: 'write', prompt: 'c', files: [] });
  const heldWrites = {
    held,
    comments: createCommentStore(h.db),
    settings: { get: () => toggles(on) },
    push: (message: Push) => {
      pushes.push(message);
      return Promise.resolve();
    },
    dataDir,
    now,
  };
  const settle = () => settleOrphans({ log: h.log, sessions: h.sessions, heldWrites });
  return { ...h, held, pushes, dataDir, settle };
};

test('after a self-update the held writes are kept for their sessions to deliver', () => {
  const h = setup();
  selfUpdateMarker.write(h.dataDir, new Date('2026-11-30T09:58:00Z'));
  expect(h.settle().resume).toEqual(['s1', 's2']);
  expect(h.held.held('s1')).toHaveLength(2);
  expect(h.pushes).toEqual([]);
});

test('after any other start every held write is dropped, and one push names them', () => {
  const h = setup();
  expect(h.settle().resume).toEqual([]);
  expect(h.held.sessions()).toEqual([]);
  expect(h.log.read('s1', 0).events.map((e) => e.payload)).toEqual([
    { seq: 1, by: 'operator', reason: 'daemon restarted' },
    { seq: 2, by: 'manager', manager: 's2', reason: 'daemon restarted' },
  ]);
  expect(h.pushes).toEqual([
    {
      session: 's1',
      type: 'restarted',
      summary:
        'Flux restarted; these held messages were not delivered: your message and a message from s2 to s1; a message to s2. Send again to continue.',
    },
  ]);
  // The operator's next send skips the nudge once, where their write was dropped.
  expect(h.held.skipNudge('s1')).toBe(true);
  expect(h.held.skipNudge('s2')).toBe(false);
});

afterEach(() => {
  vi.restoreAllMocks();
});

test("a PR wait's news and a script's message held are dropped and logged, never pushed", () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const h = setup();
  h.held.hold('s3', { seq: 1, sender: { kind: 'pr' }, kind: 'write', prompt: 'd', files: [] });
  h.held.hold('s3', { seq: 2, sender: { kind: 'script' }, kind: 'write', prompt: 'e', files: [] });
  h.settle();
  expect(h.held.sessions()).toEqual([]);
  expect(h.pushes.map((p) => p.summary)).toEqual([
    expect.stringContaining('a message from s2 to s1; a message to s2. Send again'),
  ]);
  expect(logged.mock.calls).toEqual([
    [
      "flux daemon: session s3: a background PR wait's news or a local script's message " +
        'dropped by the restart',
    ],
  ]);
});

test('with notifyOnAsk off nothing is pushed, and a box with nothing held is silent', () => {
  const h = setup(false);
  h.settle();
  expect(h.pushes).toEqual([]);
  h.settle();
  expect(h.pushes).toEqual([]);
});
