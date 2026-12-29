import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { choosyAgent, type ChoosyAgent } from '../../test/choosy-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const notes = (box: RunningBox, session: string): string[] =>
  box.bodies('note', session).map(({ text }) => text);

// One turn is over, and the agent answers to this change only at `answer`.
const world = async (
  what: string,
): Promise<ChoosyAgent & { box: RunningBox; session: string; answer: () => void }> => {
  const choosy = choosyAgent(() => []);
  const box = await runningBox(choosy.agent);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  const slow = Promise.withResolvers<void>();
  choosy.slow.set(what, slow.promise);
  choosy.asked.splice(0);
  return { ...choosy, box, session, answer: slow.resolve };
};

test.each([
  ['model small', { model: 'small' }],
  ['effort high', { effort: 'high' }],
])('a turn waits only so long for "%s", and says so', async (what, choice) => {
  const { box, session, asked, hasAsked, answer } = await world(what);
  box.command('session.model', choice, { to: session });
  box.send(session, 'more');
  await hasAsked(1);
  await vi.advanceTimersByTimeAsync(9999);
  expect(asked).toEqual([what]);
  await vi.advanceTimersByTimeAsync(1);
  await box.turns(session, 2);
  expect(notes(box, session)).toEqual([expect.stringContaining('has not answered to the change')]);
  // It is asked for nothing more until it answers.
  box.send(session, 'and more');
  await box.turns(session, 3);
  expect(asked).toEqual([what, 'send', 'send']);
  answer();
  await vi.advanceTimersByTimeAsync(0);
  box.send(session, 'the last');
  await box.turns(session, 4);
  // It has it by now.
  expect(asked).toEqual([what, 'send', 'send', 'send']);
  expect(notes(box, session)).toHaveLength(1);
});

test('what was chosen meanwhile is asked for once the late answer is there', async () => {
  const { box, session, asked, hasAsked, answer } = await world('model small');
  box.command('session.model', { model: 'small' }, { to: session });
  await hasAsked(1);
  await vi.advanceTimersByTimeAsync(10_000);
  box.command('session.model', { model: 'middle' }, { to: session });
  expect(asked).toEqual(['model small']);
  answer();
  await hasAsked(2);
  expect(asked).toEqual(['model small', 'model middle']);
});

test('a late "no" counts as well', async () => {
  const { box, session, asked, hasAsked, answer, refuses } = await world('model small');
  refuses.add('model small');
  box.command('session.model', { model: 'small' }, { to: session });
  await hasAsked(1);
  await vi.advanceTimersByTimeAsync(10_000);
  answer();
  await box.until(() => notes(box, session).length === 2);
  expect(notes(box, session)[1]).toContain('does not have the model "small"');
  expect(asked).toEqual(['model small']);
});

test('no steer gets before the message that waits for a change', async () => {
  const { box, session, asked, hasAsked, answer } = await world('model small');
  box.command('session.model', { model: 'small' }, { to: session });
  const first = box.send(session, 'first');
  await hasAsked(1);
  await box.running(session);
  const steer = box.send(session, 'steer', 'steer');
  expect(box.queue(session)).toMatchObject([{ id: steer, status: 'waiting' }]);
  answer();
  await box.turns(session, 2);
  expect(asked).toEqual(['model small', 'send', 'send']);
  expect(box.bodies('turn.ended', session)[1]?.read).toEqual([first, steer]);
});

// Each is slow, but none so slow that it is given up on by itself.
test('a turn waits no longer for several slow changes than for one', async () => {
  const { box, session, asked, hasAsked, answer, slow } = await world('model middle');
  const effort = Promise.withResolvers<void>();
  slow.set('effort max', effort.promise);
  box.command('session.model', { model: 'middle', effort: 'max' }, { to: session });
  box.send(session, 'more');
  await hasAsked(1);
  await vi.advanceTimersByTimeAsync(9000);
  answer();
  await hasAsked(2);
  await vi.advanceTimersByTimeAsync(999);
  expect(asked).toEqual(['model middle', 'effort max']);
  await vi.advanceTimersByTimeAsync(1);
  expect(asked).toEqual(['model middle', 'effort max', 'send']);
  await box.turns(session, 2);
  expect(notes(box, session)).toEqual([expect.stringContaining('the change of its effort')]);
  effort.resolve();
  await vi.advanceTimersByTimeAsync(0);
  box.send(session, 'the last');
  await box.turns(session, 3);
  expect(asked).toEqual(['model middle', 'effort max', 'send', 'send']);
});
