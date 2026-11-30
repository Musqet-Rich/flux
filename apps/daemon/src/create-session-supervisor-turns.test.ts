import type { FluxEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { nudgeHarness, nudgeSettings } from '../test/nudge-harness.ts';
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

const texts = (emitted: FluxEvent[]): string[] =>
  emitted.flatMap((e) => (fluxEvent.isKnown(e) && e.type === 'msg.user' ? [e.payload.text] : []));

const setup = async (env: NodeJS.ProcessEnv = {}, commandMs = 30_000) => {
  const settings = { ...nudgeSettings };
  const limits = { stepMs: 600_000, commandMs };
  const h = await nudgeHarness('compact-manual', env, settings, limits);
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

test('a write Claude folds into the running turn leaves nothing waiting: the next write is checked', async () => {
  const h = await setup({ FLUX_FAKE_HANG_PREFIX: 'also:' });
  // The second arrives while the first's turn runs, and makes no turn of its own.
  await h.send('go');
  expect(h.supervisor.state()).toBe('running');
  await h.send('also: and this');
  await until(() => h.idles() === 1);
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
