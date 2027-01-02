// @full-writes
import { beforeEach, expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { handUpdate, nextVersion as next, notPlaced } from '../../test/hand-update.ts';
import { rounds } from '../../test/rounds.ts';
import { never } from '../../test/running-agent.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { type UpdatingBox, updatingBox } from '../../test/updating-box.ts';
import type { AgentMessage } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// Agents at work are told that an update is about to cut them, from the command of the app to the next fluxd.

const old = '3.0.0-rc.1';
const minute = 60_000;
const warning = expect.stringContaining('Flux on this computer is about to be updated.') as string;

let box: UpdatingBox;
// What it was handed, and what it has read.
let handed: string[];
let given: string[];
let gate: PromiseWithResolvers<void>;
beforeEach(async () => {
  handed = [];
  given = [];
  gate = Promise.withResolvers();
  const tool = { do: 'tool', tool: 'Bash', output: '' } as const;
  const steps = byText({
    long: [{ ...tool, until: gate.promise }],
    endless: [{ ...tool, until: never }],
    thinks: [
      { do: 'wait', until: gate.promise },
      { ...tool, until: never },
    ],
  });
  const agent = scriptedAgent((messages) => {
    given.push(...messages.map(({ text }) => text));
    return steps(messages);
  });
  const start: typeof agent.start = async (options) => {
    const session = await agent.start(options);
    const send = session.send.bind(session);
    return Object.assign(session, {
      send: (message: AgentMessage) => {
        // Or a slip in "once for each update" would go on for ever.
        if (handed.length > 10) throw new Error('it was handed too much');
        handed.push(message.text);
        return send(message);
      },
    });
  };
  box = await updatingBox(await tempFolder(), { ...agent, start });
});

const atWork = async (title: string): Promise<void> => {
  box.open(title);
  await expect.poll(() => given).toContain(title);
};
const waiting = (): Promise<void> => expect.poll(() => box.said()?.state).toBe('waiting');

test('it is told as the wait begins, reads it in its turn, and no other turn begins for it', async () => {
  const hand = handUpdate();
  const end = await box.start(old, hand.here);
  await atWork('long');
  box.update();
  await expect.poll(() => handed).toEqual(['long', warning]);
  expect(given).toEqual(['long']);
  gate.resolve();
  await hand.until('restart');
  expect(given).toEqual(['long', warning]);
  await end();
  await box.start(next, handUpdate().here);
  await rounds();
  expect(handed).toHaveLength(2);
  expect(box.faults).toEqual([]);
});

test('cut before it was read, it is not given after the update, and the agent carries on', async () => {
  const hand = handUpdate();
  const end = await box.start(old, hand.here);
  await atWork('endless');
  box.update();
  await expect.poll(() => handed).toHaveLength(2);
  box.later(10 * minute);
  await hand.until('restart');
  await end();
  await box.start(next, handUpdate().here);
  await expect.poll(() => given).toHaveLength(2);
  expect(given[1]).toContain('Now carry on where you stopped.');
  await rounds();
  expect(given).toHaveLength(2);
});

test('with `now` nobody is told', async () => {
  const hand = handUpdate();
  await box.start(old, hand.here);
  await atWork('endless');
  box.update({ now: true });
  await hand.until('restart');
  await rounds();
  expect(handed).toEqual(['endless']);
});

test('nobody is told once it is not to wait any more', async () => {
  const hand = handUpdate();
  await box.start(old, hand.here);
  await atWork('thinks');
  box.update();
  await waiting();
  // In one go with the order, so the wait has not ended yet.
  expect(box.updates()?.cutsAt).toBeGreaterThan(0);
  expect(box.updates()?.hurry()).toBe(true);
  expect(box.updates()?.cutsAt).toBeUndefined();
  gate.resolve();
  await hand.until('restart');
  await rounds();
  expect(handed).toEqual(['thinks']);
});

test('after one that failed nothing more is said, and the next one is told of again', async () => {
  const hand = handUpdate();
  hand.switched = notPlaced('It is another one now.');
  await box.start(old, hand.here);
  await atWork('endless');
  box.update();
  await expect.poll(() => handed).toHaveLength(2);
  box.later(10 * minute);
  await expect.poll(() => box.said()?.state).toBe('failed');
  expect(box.updates()?.cutsAt).toBeUndefined();
  await rounds();
  expect(handed).toHaveLength(2);
  box.update();
  await expect.poll(() => handed).toEqual(['endless', warning, warning]);
});
