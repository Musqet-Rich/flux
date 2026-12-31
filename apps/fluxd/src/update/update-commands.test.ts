// @full-writes
import { beforeEach, expect, test } from 'vitest';

import { type HandUpdate, handUpdate, nextVersion as next } from '../../test/hand-update.ts';
import { never } from '../../test/running-agent.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { type UpdatingBox, updatingBox } from '../../test/updating-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// What an app can ask of a box about its update, while a turn runs that never ends.

const old = '3.0.0-rc.1';
const minute = 60_000;

let box: UpdatingBox;
let hand: HandUpdate;
// What came to its end, in order.
let ended: string[];
beforeEach(async () => {
  ended = [];
  const agent = scriptedAgent(() => [{ do: 'wait', until: never }]);
  const close = (): void => {
    ended.push('agents');
    agent.close();
  };
  box = await updatingBox(await tempFolder(), { ...agent, close });
  hand = handUpdate();
  box.open('endless');
});

const atWork = async (): Promise<string> => {
  await expect.poll(() => box.state(box.session('endless') ?? '')?.doing).toBe('turn');
  return box.session('endless') ?? '';
};

test('a look only looks', async () => {
  await box.start(old, hand.here);
  await atWork();
  const id = box.update({ look: true });
  await expect
    .poll(() => box.result(id))
    .toMatchObject({ state: 'done', answer: { version: next } });
  expect(box.said()).toMatchObject({ state: 'found', version: next });
  expect(hand.did).toEqual(['find']);
});

test('a session cannot be updated', async () => {
  await box.start(old, hand.here);
  const id = box.update({}, await atWork());
  await expect.poll(() => box.result(id)).toMatchObject({ state: 'refused', code: 'not_possible' });
  expect(hand.did).toEqual([]);
});

test.each([
  ['ten minutes', 10 * minute, 'restarting'],
  ['longer, such as while the box slept', 10 * minute + 1, 'waiting'],
])('`now` that is on its way for %s', async (_, passed, state) => {
  box.update({ now: true });
  box.later(passed);
  await box.start(old, hand.here);
  await expect.poll(() => box.said()?.state).toBe(state);
});

test('an old `now` does not end the wait of an update under way', async () => {
  const late = box.update({ now: true });
  box.later(11 * minute);
  await box.start(old, hand.here);
  await expect.poll(() => box.updates()?.isPaused).toBe(true);
  expect(box.result(late)?.state).toBe('started');
  const fresh = box.update({ now: true });
  await expect.poll(() => box.result(fresh)?.state).toBe('done');
  await hand.until('restart');
});

test('fluxd that ends lets the step of an update end before it ends the agents', async () => {
  const gate = Promise.withResolvers<void>();
  hand.during.switch = async () => {
    await gate.promise;
    ended.push('switch');
  };
  const end = await box.start(old, hand.here);
  await atWork();
  box.update({ now: true });
  await hand.until('switch');
  const ending = end();
  gate.resolve();
  await ending;
  expect(ended).toEqual(['switch', 'agents']);
});
