import { expect, test, vi } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { ended } from '../../test/hand-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { Agent, AgentSession, AgentStart } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// An agent whose process goes away right after its start, so that compacting cannot even begin.

const fill = (input: number) => [{ do: 'use', usage: { model: 'large', input } }] as const;
const failed = 'The context could not be compacted: the agent process is gone';
const compacted = 'The context was compacted, from 10,000 to 5,000 tokens.';

interface Going {
  readonly box: RunningBox;
  readonly session: string;
  readonly notes: () => string[];
  readonly starts: () => number;
  readonly press: () => void;
  // Resolves once it is over and so many notes are there.
  readonly over: (count: number) => Promise<void>;
}

type Dies = (options: AgentStart, one: AgentSession) => Promise<void> | void;

// A session with one turn, whose agent is gone. Its next processes go away as well, so many of them. The one
// after those opens a turn by itself so many times when it is to compact. `dies`: how one goes away.
const going = async (
  size: string,
  times: number,
  { busy = 0, dies = (_, one) => one.end() }: { busy?: number; dies?: Dies } = {},
): Promise<Going> => {
  const agent = scriptedAgent(byText({ '10k': [...fill(10_000)], '250k': [...fill(250_000)] }), {
    compact: () => Promise.resolve(5000),
  });
  const before = await runningBox(agent);
  const { session } = before.open(size);
  await before.turns(session, 1);
  await before.until(() => typeof before.state(session)?.context === 'number');
  await before.sessions.close();
  let starts = 0;
  const turns = Array.from({ length: busy }, () => ended([]));
  const start: Agent['start'] = async (options) => {
    starts += 1;
    // One that goes on without end would leave no time for anything else, not even for a time limit.
    if (starts > 30) await Promise.race([]);
    const one = await agent.start(options);
    if (starts <= times) await dies(options, one);
    const compact = one.compact.bind(one);
    const instead: AgentSession['compact'] = (keep) => {
      const end = turns.pop();
      if (!end) return compact(keep);
      options.onEvent({ kind: 'turn-opened', by: 'agent' });
      setImmediate(() => {
        options.onEvent(end);
      });
      return Promise.resolve({ ok: false, reason: 'a turn is running', isBusy: true });
    };
    return Object.assign(one, { compact: instead });
  };
  const box = await runningBox({ ...agent, start }, { in: before.folder });
  const notes = (): string[] => box.bodies('note', session).map(({ text }) => text);
  return {
    box,
    session,
    notes,
    over: (count) =>
      box.until(() => notes().length === count && box.state(session)?.doing === 'none'),
    starts: () => starts,
    press: () => {
      box.command('session.compact', { wanted: true }, { to: session });
    },
  };
};

test('it is tried twice, and then whoever asked is told', async () => {
  const { box, session, notes, starts, press, over } = await going('10k', 100);
  const { length } = box.written(session);
  press();
  await over(1);
  box.sessions.look();
  await box.sessions.close();
  expect(notes()).toEqual([failed]);
  expect(starts()).toBe(2);
  // It was asked for, begun, put off, begun again, and is over.
  expect(box.written(session).slice(length)).toEqual([
    ...Array.from({ length: 5 }, () => 'session.state'),
    'note',
    'session.state',
  ]);
  expect(box.state(session)).toMatchObject({ run: 'finished', doing: 'none', afterTurn: null });
});

test('nor is it tried without end if it goes away in a turn that it had opened by itself', async () => {
  const { box, notes, press } = await going('10k', 100, {
    dies: ({ onEvent }) => {
      onEvent({ kind: 'turn-opened', by: 'agent' });
      onEvent({ kind: 'exited', how: 'died', reason: 'made up' });
    },
  });
  press();
  await box.until(() => notes().includes(failed));
  expect(notes()).toEqual(['made up', 'made up', failed]);
});

test('one that goes away once is not told of', async () => {
  const { notes, starts, press, over } = await going('10k', 1);
  press();
  await over(1);
  expect(notes()).toEqual([compacted]);
  expect(starts()).toBe(2);
});

test('whoever asks again has it tried twice again', async () => {
  const { notes, starts, press, over } = await going('10k', 3);
  press();
  await over(1);
  press();
  await over(2);
  expect(notes()).toEqual([failed, compacted]);
  expect(starts()).toBe(4);
});

test('turns that the agent opens in between do not count', async () => {
  const { box, session, notes, starts, press, over } = await going('10k', 1, { busy: 3 });
  press();
  await over(1);
  expect(notes()).toEqual([compacted]);
  expect(box.bodies('turn.ended', session)).toHaveLength(4);
  expect(starts()).toBe(2);
});

test('a message that waits behind it is sent then', async () => {
  const { box, session, notes, starts, press } = await going('10k', 2);
  press();
  const id = box.send(session, 'hello');
  await box.turns(session, 2);
  expect(notes()).toEqual([failed]);
  expect(box.bodies('turn.ended', session).at(-1)).toMatchObject({ how: 'finished', read: [id] });
  expect(starts()).toBe(3);
});

test('what Flux begins by itself for a message is not tried again before that one', async () => {
  const { box, session, notes, starts } = await going('250k', 1);
  const id = box.send(session, 'hello');
  await box.turns(session, 2);
  expect(notes()).toEqual([]);
  expect(box.bodies('turn.ended', session).at(-1)).toMatchObject({ how: 'finished', read: [id] });
  expect(starts()).toBe(2);
});

test('nor does one that was let go of, as a sign-in was taken back while it started', async () => {
  const agent = scriptedAgent(byText({ '10k': [...fill(10_000)] }), {
    compact: () => Promise.resolve(5000),
    signIn: () => signIns.and(signIns.key),
  });
  const starts: PromiseWithResolvers<void>[] = [];
  const start: Agent['start'] = async (options) => {
    const ready = Promise.withResolvers<void>();
    starts.push(ready);
    await ready.promise;
    return agent.start(options);
  };
  const before = await runningBox(agent);
  const { session } = before.open('10k');
  await before.until(() => before.state(session)?.why === 'sign_in');
  const asked = signIns.answer(before, session, 'use');
  before.sessions.look();
  await before.turns(session, 1);
  await before.until(() => typeof before.state(session)?.context === 'number');
  await before.sessions.close();
  const box = await runningBox({ ...agent, start }, { in: before.folder });
  const notes = (): string[] => box.bodies('note', session).map(({ text }) => text);
  const letGo = async (count: number): Promise<void> => {
    await vi.waitUntil(() => starts.length === count);
    signIns.answer(box, session, null, asked);
    box.sessions.look();
    starts.at(-1)?.resolve();
    await box.until(() => box.state(session)?.doing === 'none');
    signIns.answer(box, session, 'use', asked);
    box.sessions.look();
  };
  box.command('session.compact', { wanted: true }, { to: session });
  await letGo(1);
  await letGo(2);
  await letGo(3);
  await vi.waitUntil(() => starts.length === 4);
  starts.at(-1)?.resolve();
  await box.until(() => notes().length === 1);
  expect(notes()).toEqual([compacted]);
});
