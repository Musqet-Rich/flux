// @full-writes
import { expect, test } from 'vitest';

import { awayTimes, awayWorld } from '../../test/away-world.ts';
import { managedIn } from '../../test/managed-in.ts';
import { refusingStore } from '../../test/refusing-store.ts';
import type { Step } from '../agent/script.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// After a long time away, whoever wrote since wants the session to go on, and a manager is somebody
// who writes (4-session-life, 3.2).

const { day } = awayTimes;
const out: Step = {
  do: 'end-turn',
  as: { how: 'out', why: 'service', reason: 'Out of reach.' },
};

// Only in its first turn.
const agentThatRunsOut = (): { agent: ReturnType<typeof scriptedAgent>; given: string[] } => {
  const given: string[] = [];
  const agent = scriptedAgent((messages) => {
    given.push(...messages.map(({ text }) => text));
    return given.length === 1 ? [out] : [];
  });
  return { agent, given };
};

test('an order that comes before the person could be asked has it go on', async () => {
  const { agent, given } = agentThatRunsOut();
  const { box, startAgain } = await awayWorld(agent);
  const { session, lead, orderAll } = managedIn(box);
  await orderAll('hello');
  const { around, free } = refusingStore('"why":"away"');
  const next = await startAgain(2 * day, { around });
  await next.until(() => next.troubles.length > 0);
  const order = { message: { text: 'new' }, mode: 'queue' } as const;
  next.command('session.send', order, { to: session, by: `session:${lead}`, term: 1 });
  free();
  next.sessions.look();
  await next.turns(session, 3);
  expect(given).toEqual([
    expect.stringContaining('hello'),
    expect.stringContaining('carry on'),
    expect.stringContaining('new'),
  ]);
});
