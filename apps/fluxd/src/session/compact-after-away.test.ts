import { expect, test, vi } from 'vitest';

import { type AwayWorld, awayTimes, awayWorld, hasBegun } from '../../test/away-world.ts';
import { byText } from '../../test/by-text.ts';
import { rounds } from '../../test/rounds.ts';
import { never, say } from '../../test/running-agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// Compacting beside a long time away (4-session-life, 3.2 and 3.9).

const { day } = awayTimes;
const asks = { run: 'needs_you', why: 'away', doing: 'none' };

interface World extends AwayWorld {
  // What was given to the agent, and that it compacted, in this order.
  readonly did: string[];
}

const world = async (until: Promise<unknown>): Promise<World> => {
  const did: string[] = [];
  const fill = { do: 'use', usage: { model: 'large', input: 50_000 } } as const;
  const steps = byText({ hello: [fill], work: [say('I begin.'), { do: 'wait', until: never }] });
  const agent = scriptedAgent(
    (messages) => {
      did.push(...messages.map(({ text }) => text));
      return steps(messages);
    },
    {
      compact: async () => {
        did.push('compact');
        await until;
        return 5000;
      },
    },
  );
  return { ...(await awayWorld(agent)), did };
};

test('one that was asked for during a turn waits for the person as well', async () => {
  const { box, startAgain, did } = await world(Promise.resolve());
  const { session } = box.open('hello');
  await box.turns(session, 1);
  box.send(session, 'work');
  await hasBegun(box, session);
  box.command('session.compact', { wanted: true }, { to: session });
  expect(box.state(session)?.afterTurn?.compact).toBeDefined();
  const next = await startAgain(2 * day);
  await next.turns(session, 2);
  await rounds();
  expect(next.state(session)).toMatchObject(asks);
  expect(did).toEqual(['hello', 'work']);
  next.command('session.continue', {}, { to: session });
  await next.turns(session, 3);
  expect(did).toEqual(['hello', 'work', 'compact', expect.stringContaining('fluxd was ended')]);
});

test('one that was under way at the sleep ends, and then the person is asked', async () => {
  const go = Promise.withResolvers<null>();
  const { box, sleep, did } = await world(go.promise);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  box.command('session.compact', { wanted: true }, { to: session });
  await vi.waitFor(() => {
    expect(did).toEqual(['hello', 'compact']);
  });
  const id = box.send(session, 'more');
  sleep(2 * day);
  await rounds();
  // Until that is written the note of when the box was last awake does not move.
  expect(box.sessions.isTakenUp()).toBe(false);
  go.resolve(null);
  await box.until(() => box.state(session)?.why === 'away');
  await rounds();
  expect(box.state(session)).toMatchObject({ ...asks, context: 5000 });
  expect(box.queue(session)).toMatchObject([{ id, status: 'held' }]);
  expect(box.sessions.isTakenUp()).toBe(true);
  expect(did).toEqual(['hello', 'compact']);
});
