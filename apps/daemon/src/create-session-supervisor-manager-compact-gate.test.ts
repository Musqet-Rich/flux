import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import { appendFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { nudgeHarness, nudgeSettings } from '../test/nudge-harness.ts';
import { sessionHarness } from '../test/session-harness.ts';

// When a manager's `/compact` (ADR 0042 § 20) is taken, through the real supervisor and the fake
// agent replaying a real capture: refused while a write waits for a turn, while a sequence runs or
// where no compaction step can run; waiting out a turn the harness started; and sent to a fresh
// process when the session ended.

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

const started = (emitted: FluxEvent[]): string[][] =>
  emitted.flatMap((e) =>
    fluxEvent.isKnown(e) && e.type === 'turn.started' ? [e.payload.provenance ?? []] : [],
  );

const setup = async (env: NodeJS.ProcessEnv, fixture = 'compact-manual', settleMs = 30_000) => {
  const limits = { stepMs: 600_000, commandMs: 30_000 };
  const h = await nudgeHarness(fixture, env, nudgeSettings, { limits, settleMs });
  const send = (text: string) => h.supervisor.send(text, [], [], null, [], 'operator');
  return { ...h, send };
};

const busy = "session s1 is busy; a manager's /compact goes only to an idle session";

test('refused while a write sent during the last turn still waits for a turn of its own', async () => {
  const h = await setup({ FLUX_FAKE_HANG_PREFIX: 'go' }, 'compact-manual', 300);
  await h.send('go');
  await h.supervisor.send('also', [], [], null, [], { manager: 'm1' });
  await until(() => h.supervisor.state() === 'idle');
  expect(h.supervisor.unconsumed()).toBe(true);
  await expect(h.supervisor.managerCompact('/compact', 'm1')).rejects.toThrow(busy);
  await h.supervisor.close();
});

test('refused while a nudge sequence runs', async () => {
  const h = await setup({ FLUX_FAKE_HANG_PREFIX: 'Flux:' });
  await h.send('go');
  await until(() => h.supervisor.state() === 'idle');
  await h.send('carry on');
  await until(() => h.sent().length === 2);
  await expect(h.supervisor.managerCompact('/compact', 'm1')).rejects.toThrow(busy);
  await h.supervisor.close();
});

test('refused, logging nothing, where no compaction step can run', async () => {
  const h = await sessionHarness();
  await expect(h.supervisor.managerCompact('/compact', 'm1')).rejects.toThrow(
    "session s1 can't compact now",
  );
  expect(h.emitted).toEqual([]);
  const archived = await setup({});
  archived.sessions.setArchived('s1', true);
  await expect(archived.supervisor.managerCompact('/compact', 'm1')).rejects.toThrow(
    "can't compact now",
  );
  await h.supervisor.close();
  await archived.supervisor.close();
});

test('refused when the store says the session is down', async () => {
  const h = await setup({});
  h.db.prepare("UPDATE sessions SET down = 1 WHERE session = 's1'").run();
  await expect(h.supervisor.managerCompact('/compact', 'm1')).rejects.toThrow('session s1 is down');
  await h.supervisor.close();
});

test('taken during a turn the harness started, and sent when that turn ends', async () => {
  const steps = join(mkdtempSync(join(tmpdir(), 'flux-steps-')), 'steps');
  const h = await setup({ FLUX_FAKE_STEP_FILE: steps }, 'compact-no-op');
  await h.send('go');
  await until(() => h.supervisor.state() === 'idle');
  appendFileSync(steps, 'open\n');
  await until(() => h.emitted.filter((e) => e.type === 'msg.assistant').length === 2);
  const seq = await h.supervisor.managerCompact('/compact', 'm1');
  expect(h.sent()).toEqual(['go']);
  const held = await h.send('carry on');
  expect(h.supervisor.holds(held)).toBe(true);
  appendFileSync(steps, 'close\n');
  await until(() => h.sent().length === 3);
  await until(() => h.supervisor.state() === 'idle');
  expect(h.sent()).toEqual(['go', '/compact', 'carry on']);
  // Its row is skipped by a read; the harness's turn before it is not.
  expect(h.held.skips('s1')[0]).toEqual([seq, seq]);
  // The compact turn after the wait is the box's own; the held write's turn is the operator's.
  expect(started(h.emitted).slice(-2)).toEqual([['self'], ['operator']]);
  await h.supervisor.close();
});

test('an ended session with no process is respawned for it', async () => {
  const h = await setup({ FLUX_FAKE_EXIT_AFTER_TURNS: '1' });
  await h.send('go');
  await until(() => h.supervisor.state() === 'ended');
  await h.supervisor.managerCompact('/compact', 'm1');
  await until(() => h.emitted.some((e) => e.type === 'compact.boundary'));
  expect(h.spawns).toHaveLength(2);
  expect(started(h.emitted)).toEqual([['operator'], ['self']]);
  await h.supervisor.close();
});
