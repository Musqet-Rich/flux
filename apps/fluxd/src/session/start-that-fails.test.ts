import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { rounds } from '../../test/rounds.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { Agent } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// An agent that does not start leaves nothing behind that looks like one that runs. To compact a context it
// has to run too.

const fill = (input: number) => [{ do: 'use', usage: { model: 'large', input } }] as const;
const failed = 'The context could not be compacted: It cannot be started.';
const compacted = 'The context was compacted, from 10,000 to 5,000 tokens.';

interface Failing {
  readonly box: RunningBox;
  readonly session: string;
  readonly notes: () => string[];
  // What was done, in this order: `tidied` what an earlier process left, `failed` to start, or `started`.
  readonly done: string[];
  // Asks for it, and gives back once so many notes are there.
  readonly compact: (notes: number) => Promise<void>;
}

// A session with one turn, whose agent is gone, and does not start the next times.
const failing = async (size: string, times: number): Promise<Failing> => {
  const agent = scriptedAgent(byText({ '10k': [...fill(10_000)], '250k': [...fill(250_000)] }), {
    compact: () => Promise.resolve(5000),
  });
  const before = await runningBox(agent);
  const { session } = before.open(size);
  await before.turns(session, 1);
  await before.until(() => typeof before.state(session)?.context === 'number');
  await before.sessions.close();
  const left = Array.from({ length: times }, () => new Error('It cannot be started.'));
  const done: string[] = [];
  const start: Agent['start'] = (options) => {
    const error = left.pop();
    done.push(error ? 'failed' : 'started');
    return error ? Promise.reject(error) : agent.start(options);
  };
  // Each try looks at it first. One that never ends would leave no time for anything else, not even for
  // the time limit of a test, so after so many there is no answer any more.
  let looks = 0;
  const signIn: Agent['signIn'] = (...asked) => {
    looks += 1;
    return looks > 30 ? Promise.race([]) : agent.signIn(...asked);
  };
  const endLeftovers = (): Promise<void> => {
    done.push('tidied');
    return Promise.resolve();
  };
  const box = await runningBox({ ...agent, start, signIn }, { in: before.folder, endLeftovers });
  const notes = (): string[] => box.bodies('note', session).map(({ text }) => text);
  const compact = async (count: number): Promise<void> => {
    box.command('session.compact', { wanted: true }, { to: session });
    await box.until(() => notes().length === count && box.state(session)?.doing === 'none');
  };
  return { box, session, notes, done, compact };
};

test('each time that somebody asks for it they are told, and it is over', async () => {
  const { box, session, notes, compact } = await failing('10k', 2);
  await compact(1);
  await compact(2);
  expect(notes()).toEqual([failed, failed]);
  expect(box.state(session)).toMatchObject({ run: 'finished', doing: 'none', afterTurn: null });
  await compact(3);
  expect(notes().at(-1)).toBe(compacted);
});

test('a message after that starts the agent anew', async () => {
  const { box, session, done, compact } = await failing('10k', 1);
  await compact(1);
  done.splice(0);
  const id = box.send(session, 'hello');
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session).at(-1)).toMatchObject({ how: 'finished', read: [id] });
  // What the one that failed may have left is ended before.
  expect(done).toEqual(['tidied', 'started']);
});

test('nor does it hold up a message that it was to be done for', async () => {
  const { box, session } = await failing('250k', 1);
  const id = box.send(session, 'hello');
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session).at(-1)).toMatchObject({ how: 'finished', read: [id] });
});

test('a message goes on once a start works again', async () => {
  const { box, session, done } = await failing('10k', 2);
  box.send(session, 'one');
  await box.turns(session, 2);
  box.send(session, 'two');
  await box.turns(session, 3);
  const id = box.send(session, 'three');
  await box.until(() => box.bodies('turn.ended', session).some(({ read }) => read.includes(id)));
  expect(box.bodies('turn.ended', session).at(-1)?.how).toBe('finished');
  expect(done.filter((one) => one !== 'tidied')).toEqual(['failed', 'failed', 'started']);
});

// Its first process is gone before it has started, and that start fails only by `reject`.
const goneAtFirst = (): Pick<Agent, 'start'> & {
  readonly agent: Agent;
  readonly reject: (error: Error) => void;
  readonly starts: () => number;
} => {
  const agent = scriptedAgent(byText({}));
  const { promise, reject } = Promise.withResolvers<never>();
  let starts = 0;
  const start: Agent['start'] = (options) => {
    starts += 1;
    if (starts > 1) return agent.start(options);
    options.onEvent({ kind: 'exited', how: 'died', reason: 'made up' });
    return promise;
  };
  return { agent, start, reject, starts: () => starts };
};

test('one whose process is gone already says nothing of the next one', async () => {
  const { agent, start, reject, starts } = goneAtFirst();
  const box = await runningBox({ ...agent, start });
  const { session } = box.open('one');
  await box.turns(session, 1);
  box.send(session, 'two');
  await box.turns(session, 2);
  reject(new Error('It cannot be started.'));
  await rounds();
  box.send(session, 'three');
  await box.turns(session, 3);
  // The second one runs on, and its turn did not fail.
  expect(starts()).toBe(2);
  expect(box.bodies('turn.ended', session).at(-1)?.how).toBe('finished');
});
