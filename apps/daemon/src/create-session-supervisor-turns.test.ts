import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import { appendFileSync, mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, test, vi } from 'vitest';

import { nudgeHarness, nudgeSettings } from '../test/nudge-harness.ts';
import { sessionHarness } from '../test/session-harness.ts';
import { nudgeTexts } from './nudge-texts.ts';

// Which write starts a turn, through the real supervisor and the fake agent replaying a real
// capture (ADR 0042 § 20). The bookkeeping must heal itself whenever a write makes no turn of its
// own, erring towards checking the next write; and a write's log row and its delivery to the agent
// must stay together, whatever the other writes around it are doing.

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

const states = (emitted: FluxEvent[]): string[] =>
  emitted.flatMap((e) =>
    fluxEvent.isKnown(e) && e.type === 'session.state' ? [e.payload.state] : [],
  );

const reasons = (emitted: FluxEvent[]): string[] =>
  emitted.flatMap((e) =>
    fluxEvent.isKnown(e) && e.type === 'session.state' ? [e.payload.reason ?? ''] : [],
  );

const texts = (emitted: FluxEvent[]): string[] =>
  emitted.flatMap((e) => (fluxEvent.isKnown(e) && e.type === 'msg.user' ? [e.payload.text] : []));

const settleMs = 500;

// The settle window runs out: only the timers are faked, so the agent's process and the polling
// above go on as they are.
const settled = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(settleMs);
};

// For the tests that wait it out.
const fakeTimers = (): void => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
};

afterEach(() => {
  vi.useRealTimers();
});

const setup = async (
  env: NodeJS.ProcessEnv = {},
  commandMs = 30_000,
  fixture = 'compact-manual',
) => {
  const settings = { ...nudgeSettings };
  const limits = { stepMs: 600_000, commandMs };
  const h = await nudgeHarness(fixture, env, settings, { limits, settleMs });
  const idles = (): number => states(h.emitted).filter((s) => s === 'idle').length;
  const send = (text: string) => h.supervisor.send(text, [], [], null, [], 'operator');
  // Red lowered under the size and the session levelled again, so its next write is due a nudge.
  const redAgain = (): void => {
    settings.contextRedTokens = 16_000;
    h.tracker()?.relevelAll();
  };
  return { ...h, idles, send, redAgain };
};

const png = fileURLToPath(new URL('../test/red.png', import.meta.url));
const image = { id: 'a1', name: 'red.png', mime: 'image/png', size: statSync(png).size, path: png };

test('a write Claude folds into the running turn is forgotten once no turn starts: the next is checked', async () => {
  fakeTimers();
  const h = await setup({ FLUX_FAKE_HANG_PREFIX: 'also:' });
  // The second arrives while the first's turn runs, and makes no turn of its own.
  await h.send('go');
  expect(h.supervisor.state()).toBe('running');
  await h.send('also: and this');
  await until(() => h.idles() === 1);
  await settled();
  const seq = await h.send('carry on');
  expect(h.supervisor.holds(seq)).toBe(true);
  await until(() => h.idles() === 2);
  expect(h.sent()).toEqual([
    'go',
    'also: and this',
    nudgeTexts.nudge(19_535),
    `/compact ${nudgeTexts.staleFocus}`,
    'carry on',
  ]);
  // Afterwards a write passes as usual and the session goes idle once more.
  const after = await h.send('thanks');
  expect(h.supervisor.holds(after)).toBe(false);
  await until(() => h.idles() === 3);
  expect(h.sent().at(-1)).toBe('thanks');
  await h.supervisor.close();
});

test('a held command that starts no turn: the writes behind it start their own, and the next is checked', async () => {
  const h = await setup({ FLUX_FAKE_HANG_PREFIX: '/noop' }, 20);
  await h.send('go');
  await until(() => h.idles() === 1);
  await h.send('/noop');
  const seq = await h.send('carry on');
  expect(h.supervisor.holds(seq)).toBe(true);
  await until(() => h.idles() === 2);
  expect(h.sent().slice(-2)).toEqual(['/noop', 'carry on']);
  expect(states(h.emitted)).toEqual(['running', 'idle', 'running', 'idle']);
  // Nothing is left counted as waiting: the next idle write over a threshold is held and checked.
  h.redAgain();
  const next = await h.send('next');
  expect(h.supervisor.holds(next)).toBe(true);
  await until(() => h.idles() === 3);
  expect(h.sent().at(-1)).toBe('next');
  await h.supervisor.close();
});

test('a write sent while an earlier one is still pending passes straight through, never held', async () => {
  fakeTimers();
  const h = await setup({ FLUX_FAKE_QUEUE_PREFIX: 'queued:' });
  await h.send('go');
  // Sent during the first turn; Claude runs it as a turn of its own, but only later.
  await h.send('queued: A');
  await until(() => h.idles() === 1);
  // The session is idle and over a threshold, but A has not started yet: B is not held, so no
  // nudge goes in behind A to be taken for A's turn.
  const b = await h.send('B');
  expect(h.supervisor.holds(b)).toBe(false);
  // T1, then A's turn and B's, each ending idle.
  await until(() => h.idles() === 3);
  expect(h.sent()).toEqual(['go', 'queued: A', 'B']);
  // Nothing is left pending: the next write is checked.
  await settled();
  const next = await h.send('next');
  expect(h.supervisor.holds(next)).toBe(true);
  await until(() => h.sent().at(-1) === 'next');
  await h.supervisor.close();
});

test('two writes queued behind a turn run as turns of their own, and neither is checked as self-started', async () => {
  fakeTimers();
  const h = await setup();
  await h.send('go');
  await h.send('A');
  await h.send('B');
  await until(() => h.idles() === 3);
  expect(h.sent()).toEqual(['go', 'A', 'B']);
  expect(h.held.sequence('s1')).toBeNull();
  await h.supervisor.close();
});

test('an agent that cannot be started ends the session saying so', async () => {
  const h = await sessionHarness({}, undefined, join(tmpdir(), 'flux-no-such-claude'));
  await h.supervisor.send('go');
  await until(() => h.supervisor.state() === 'ended');
  expect(reasons(h.emitted).at(-1)).toBe('agent could not be started');
  await h.supervisor.close();
});

const turnEnds = (emitted: FluxEvent[]): number =>
  emitted.filter((e) => e.type === 'turn.ended').length;

test('a turn that opens with init alone (a no-op /compact, real capture) claims the write pending behind it', async () => {
  fakeTimers();
  const h = await setup({}, 30_000, 'compact-no-op');
  await h.send('go');
  await h.send('/compact');
  await until(() => turnEnds(h.emitted) === 2);
  // Its turn was the pending write's, so nothing is left pending: the next write is checked.
  const next = await h.send('next');
  expect(h.supervisor.holds(next)).toBe(true);
  await h.supervisor.close();
});

test("a write's log row and its delivery stay in the same order when one carries an image", async () => {
  const h = await setup();
  await Promise.all([
    h.supervisor.send('A', [], [], null, [image], 'operator'),
    h.supervisor.send('B', [], [], null, [], 'operator'),
  ]);
  await until(() => h.sent().length === 2);
  const delivered = h.sent().map((t) => String(t).slice(0, 1));
  expect(texts(h.emitted)).toEqual(delivered);
  await h.supervisor.close();
});

test('a close while an image is read refuses the write: nothing is logged and no agent spawned', async () => {
  const h = await setup();
  const sending = h.supervisor.send('A', [], [], null, [image], 'operator');
  await h.supervisor.close();
  await expect(sending).rejects.toThrow(/closed/u);
  expect(texts(h.emitted)).toEqual([]);
  expect(h.spawns).toEqual([]);
});

test('an archive while the sequence prepares the notes file: no sequence is kept, no agent spawned', async () => {
  const h = await setup();
  await h.send('go');
  await until(() => h.idles() === 1);
  const sending = h.send('carry on');
  await until(() => h.held.held('s1').length === 1);
  await h.supervisor.close();
  await sending;
  expect(h.held.sequence('s1')).toBeNull();
  expect(h.sent()).toEqual(['go']);
  expect(h.spawns).toHaveLength(1);
});

const assistants = (emitted: FluxEvent[]): number =>
  emitted.filter((e) => e.type === 'msg.assistant').length;

test('a harness turn with no requesting line, ending while idle during the prep, lets the nudge go', async () => {
  const steps = join(mkdtempSync(join(tmpdir(), 'flux-steps-')), 'steps');
  const h = await setup({ FLUX_FAKE_STEP_FILE: steps }, 30_000, 'compact-no-op');
  await h.send('go');
  await until(() => h.idles() === 1);
  // A turn the harness started opens (init, a synthetic assistant line, real capture), never
  // showing the session running; the operator's write arrives while it is open.
  appendFileSync(steps, 'open\n');
  await until(() => assistants(h.emitted) === 2);
  const seq = await h.send('carry on');
  expect(h.supervisor.holds(seq)).toBe(true);
  expect(h.sent()).toEqual(['go']);
  // Its result ends it while the session is still reported idle: the nudge goes then.
  appendFileSync(steps, 'close\n');
  await until(() => h.idles() === 2);
  expect(h.sent()).toEqual([
    'go',
    nudgeTexts.nudge(19_645),
    `/compact ${nudgeTexts.staleFocus}`,
    'carry on',
  ]);
  await h.supervisor.close();
});
