// @full-writes
import { expect, test } from 'vitest';

import { aFile } from '../../test/a-file.ts';
import { ended, type HandAgent, handAgent } from '../../test/hand-agent.ts';
import { managedIn } from '../../test/managed-in.ts';
import { rounds } from '../../test/rounds.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { withHistory } from '../../test/watched-agent.ts';
import type { AgentEvent, TurnEnd } from '../agent/agent.ts';

// An agent that crashes in turns which it opened by itself does not carry on for ever: a crash loop costs two
// turns (4-session-life, 3.2).

const MINUTE = 60_000;
const opened: AgentEvent = { kind: 'turn-opened', by: 'message' };
const own: AgentEvent = { kind: 'turn-opened', by: 'agent' };
const died: AgentEvent = { kind: 'exited', how: 'died', reason: 'It broke.' };

interface Crashing {
  readonly box: RunningBox;
  readonly hand: HandAgent;
  readonly session: string;
  // It reads what it was given last, finishes that or ends it so, opens a turn by itself and crashes in it, this
  // much later.
  readonly crash: (after?: number, as?: TurnEnd) => Promise<void>;
  // The first part of that, up to the turn that it opens by itself.
  readonly finish: (after?: number, as?: TurnEnd) => void;
  // It has read what it was given last.
  readonly reads: () => string;
}

const crashing = async (): Promise<Crashing> => {
  let time = 1000;
  const hand = handAgent();
  const read = new Set<string>();
  const agent = withHistory(hand.agent, () => Promise.resolve({ read, doubtful: false }));
  const box = await runningBox(agent, { now: () => time });
  const { session, order } = managedIn(box);
  order('hello');
  await hand.gave(1);
  const reads = (): string => {
    const id = String(hand.given.at(-1)?.id);
    read.add(id);
    return id;
  };
  const finish: Crashing['finish'] = (after = 0, as) => {
    const id = reads();
    hand.tell(opened, as ? { kind: 'turn-ended', answered: [id], usage: [], ...as } : ended([id]));
    time += after;
    hand.tell(own);
  };
  return {
    box,
    hand,
    session,
    reads,
    finish,
    crash: async (after, as) => {
      finish(after, as);
      hand.tell(died);
      await rounds();
    },
  };
};

const stands = ({ box, session }: Crashing): unknown => {
  const { run, why } = box.state(session) ?? {};
  return { run, why };
};

test('one that crashes again right after its "carry on" is for the person to look at', async () => {
  const its = await crashing();
  await its.crash();
  expect(its.hand.given).toHaveLength(2);
  await its.crash();
  expect(its.hand.given).toHaveLength(2);
  expect(stands(its)).toEqual({ run: 'needs_you', why: 'cut' });
  // Its manager hears of that.
  expect(its.box.bodies('report', its.session).at(-1)).toMatchObject({ code: 'cut' });
});

test('however far apart its crashes are, it carries on three times in a row', async () => {
  const its = await crashing();
  for (const count of [2, 3, 4, 4]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    await its.crash(120 * MINUTE);
    expect(its.hand.given).toHaveLength(count);
  }
  expect(stands(its)).toEqual({ run: 'needs_you', why: 'cut' });
});

const failed: TurnEnd = { how: 'failed', why: 'other', reason: 'It broke.' };
const service: TurnEnd = { how: 'out', why: 'service', reason: 'Out of reach.' };
const limit: TurnEnd = { how: 'out', why: 'limit', reason: 'No more.', resetsAt: 0 };

test.each([61, 120])('nor for ever if each fails, %i minutes apart', async (minutes) => {
  const its = await crashing();
  await its.crash();
  for (const count of [3, 4, 4]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    await its.crash(minutes * MINUTE, failed);
    expect(its.hand.given).toHaveLength(count);
  }
  expect(stands(its)).toEqual({ run: 'needs_you', why: 'cut' });
  expect(its.box.bodies('report', its.session).at(-1)).toMatchObject({ code: 'cut' });
});

test.each([
  ['the service', service],
  ['the account', limit],
])('what %s ended does not count', async (_, out) => {
  const its = await crashing();
  await its.crash();
  for (const [count, as] of [
    [3, failed],
    [4, out],
    [5, out],
    [6, failed],
    [6, failed],
  ] as const) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    await its.crash(120 * MINUTE, as);
    expect(its.hand.given).toHaveLength(count);
  }
  expect(stands(its)).toEqual({ run: 'needs_you', why: 'cut' });
});

test('the word of somebody has it carry on again', async () => {
  const its = await crashing();
  await its.crash();
  await its.crash();
  its.box.send(its.session, 'try this');
  await its.hand.gave(3);
  await its.crash();
  expect(its.hand.given.at(-1)?.text).toContain('It broke.');
});

// It waits behind each "carry on", so nothing would end that.
test('nor for ever while a message waits for its files', async () => {
  const its = await crashing();
  const message = { text: 'late', attachments: [aFile('abc').named] };
  its.box.command('session.send', { message, mode: 'queue' }, { to: its.session });
  for (const count of [2, 3, 4, 4]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    await its.crash();
    expect(its.hand.given).toHaveLength(count);
  }
  expect(stands(its)).toEqual({ run: 'needs_you', why: 'cut' });
});

test('a steer in the turn on a "carry on" has it carry on again', async () => {
  const its = await crashing();
  await its.crash();
  its.hand.tell(opened);
  const first = String(its.hand.given.at(-1)?.id);
  its.box.send(its.session, 'also this', 'steer');
  await its.hand.gave(3);
  its.hand.tell(ended([first, String(its.hand.given.at(-1)?.id)]), own, died);
  await its.hand.gave(4);
  expect(its.hand.given.at(-1)?.text).toContain('It broke.');
});

// The count begins anew with that word, also if the agent had carried on often enough before it.
test('a steer in the turn that it opened by itself has it carry on, three times again', async () => {
  const its = await crashing();
  for (const count of [2, 3, 4]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    await its.crash(120 * MINUTE);
    expect(its.hand.given).toHaveLength(count);
  }
  its.finish(120 * MINUTE);
  its.box.send(its.session, 'try this', 'steer');
  await its.hand.gave(5);
  its.reads();
  its.hand.tell(died);
  await its.hand.gave(6);
  expect(its.hand.given.at(-1)?.text).toContain('It broke.');
  for (const count of [7, 8, 8]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    await its.crash(120 * MINUTE);
    expect(its.hand.given).toHaveLength(count);
  }
  expect(stands(its)).toEqual({ run: 'needs_you', why: 'cut' });
});
