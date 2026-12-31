// @full-writes
import { beforeEach, expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { handUpdate, nextVersion as next, notPlaced } from '../../test/hand-update.ts';
import { rounds } from '../../test/rounds.ts';
import { never, say } from '../../test/running-agent.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { type UpdatingBox, updatingBox } from '../../test/updating-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// An update of a box with sessions at work, from the command of the app to the next fluxd.

const old = '3.0.0-rc.1';
const minute = 60_000;

let box: UpdatingBox;
let given: string[];
let gate: PromiseWithResolvers<void>;
beforeEach(async () => {
  given = [];
  gate = Promise.withResolvers();
  const steps = byText({
    long: [say('I begin.'), { do: 'wait', until: gate.promise }],
    endless: [say('I begin.'), { do: 'wait', until: never }],
  });
  const agent = scriptedAgent((messages) => {
    given.push(...messages.map(({ text }) => text));
    return steps(messages);
  });
  box = await updatingBox(await tempFolder(), agent);
});

const sessionOf = (title: string): string => {
  const session = box.session(title);
  expect.assert(session !== undefined);
  return session;
};
// Until this one is in its turn. Gives back its session.
const atWork = async (title: string): Promise<string> => {
  box.open(title);
  await expect.poll(() => given).toContain(title);
  return sessionOf(title);
};
const paused = (): Promise<void> => expect.poll(() => box.updates()?.isPaused).toBe(true);

test('what is sent while it waits comes to the agent after an update that failed', async () => {
  const hand = handUpdate();
  hand.switched = notPlaced('It is another one now.');
  await box.start(old, hand.here);
  const working = await atWork('long');
  box.open('first');
  await expect.poll(() => given).toContain('first');
  const idle = sessionOf('first');
  await expect.poll(() => box.state(idle)?.doing).toBe('none');
  const id = box.update();
  await paused();
  expect(box.said()).toMatchObject({ state: 'waiting', sessions: [working] });
  box.send(idle, 'held');
  box.open('new');
  await rounds();
  expect(given).toEqual(['long', 'first']);
  gate.resolve();
  await expect.poll(() => given.toSorted()).toEqual(['first', 'held', 'long', 'new']);
  expect(box.result(id)).toMatchObject({ state: 'failed', code: 'not_updated' });
  expect(box.said()).toMatchObject({ state: 'failed', why: 'It is another one now.' });
  expect(box.faults).toEqual([]);
});

test('with "Always ask" nobody is asked after it, and what was sent meanwhile comes then', async () => {
  const hand = handUpdate();
  const end = await box.start(old, hand.here);
  box.set('ask');
  const working = await atWork('long');
  const id = box.update();
  await paused();
  box.send(working, 'held');
  box.open('new');
  gate.resolve();
  await hand.until('restart');
  await rounds();
  expect(given).toEqual(['long']);
  await end();
  expect(box.mark()).toBe(`${next}\n`);

  box.later(minute);
  await box.start(next, handUpdate().here);
  await expect.poll(() => given.toSorted()).toEqual(['held', 'long', 'new']);
  expect(box.said()).toMatchObject({ state: 'updated', version: next });
  expect(box.result(id)).toMatchObject({ state: 'done', answer: { version: next } });
  await expect.poll(box.mark).toBeUndefined();
  expect(box.faults).toEqual([]);
});

test.each([
  // The clock of the test makes a leap for it, which is a sleep, and "Always ask" asks after one.
  ['after ten minutes', {}, 'ask-after-24h', 10 * minute],
  ['at once if it is told so', { now: true }, 'ask', 0],
] as const)(
  'a turn that never ends is cut %s, and carries on',
  async (_, args, setting, passed) => {
    const hand = handUpdate();
    const end = await box.start(old, hand.here);
    box.set(setting);
    const working = await atWork('endless');
    box.update(args);
    await expect.poll(() => hand.did).toContain('place');
    box.later(passed);
    await hand.until('restart');
    await end();
    await box.start(next, handUpdate().here);
    await expect.poll(() => given).toHaveLength(2);
    // So that the agent knows what became of its subagents.
    expect(given[1]).toMatch(
      /^This is from Flux\. fluxd was updated during this turn, and the agent was ended for it\. Subagents of this turn ended with it, .* may be lost\. .*Now carry on where you stopped\.$/u,
    );
    expect(box.state(working)).not.toMatchObject({ why: 'away' });
  },
);

test('a second update soon after the first does not ask either', async () => {
  // As the first one left it: a start that does not ask makes no new note for ten minutes.
  box.awake(-9 * minute);
  await (
    await box.start(old, handUpdate().here)
  )();
  box.later(4 * minute);
  const hand = handUpdate();
  const end = await box.start(old, hand.here);
  box.set('ask');
  const working = await atWork('endless');
  box.update({ now: true });
  await hand.until('restart');
  await end();
  await box.start(next, handUpdate().here);
  await expect.poll(() => given).toHaveLength(2);
  expect(box.state(working)).not.toMatchObject({ why: 'away' });
});

test('ended before the switch, the same version starts, and "Always ask" asks', async () => {
  const hand = handUpdate();
  const end = await box.start(old, hand.here);
  box.set('ask');
  const working = await atWork('endless');
  const id = box.update();
  await paused();
  await end();
  await box.start(old, handUpdate().here);
  await expect.poll(() => box.state(working)).toMatchObject({ run: 'needs_you', why: 'away' });
  expect(box.said()).toMatchObject({ state: 'failed', version: next });
  expect(box.said()?.why).toContain(`goes on with ${old}`);
  expect(box.result(id)).toMatchObject({ state: 'failed', code: 'not_updated' });
});

test('a second command is told of the first, and one with `now` has it wait no more', async () => {
  const hand = handUpdate();
  await box.start(old, hand.here);
  await atWork('endless');
  box.update();
  await paused();
  const second = box.update();
  await expect
    .poll(() => box.result(second))
    .toMatchObject({ state: 'refused', code: 'under_way' });
  const look = box.update({ look: true, now: true });
  await expect.poll(() => box.result(look)).toMatchObject({ state: 'refused' });
  expect(hand.did).toEqual(['find', 'place']);
  const third = box.update({ now: true });
  await expect.poll(() => box.result(third)).toMatchObject({ answer: { version: next } });
  await hand.until('restart');
});
