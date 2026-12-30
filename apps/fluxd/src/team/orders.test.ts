import type { CommandArgs } from '@flux/protocol';
import { expect, test } from 'vitest';

import { handAgent } from '../../test/hand-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { teamIn } from '../../test/team-world.ts';

const args: CommandArgs['session.send'] = { message: { text: 'Go on.' }, mode: 'steer' };

test('an order after a Stop of the person is done, and the history says who gave which', async () => {
  const hand = handAgent({ stop: () => Promise.resolve() });
  const box = await runningBox(hand.agent);
  const { add } = teamIn(box.store);
  const lead = add('lead', 'director');
  const by = { by: `session:${lead}`, term: 1 };
  const message = { text: 'Begin.' };
  const opening = box.command(
    'session.open',
    { agent: 'claude', title: 'x', message, reportsTo: lead },
    by,
  );
  await hand.gave(1);
  const session = String(box.store.values('queue')[0]?.session);
  hand.tell(
    { kind: 'turn-opened', by: 'message' },
    { kind: 'message', id: opening, state: 'read' },
  );
  const turn = String(box.state(session)?.turn?.id);
  const stop = box.command('session.stop', { turn }, { to: session });
  hand.tell({ kind: 'turn-ended', how: 'stopped', answered: [opening], usage: [] });
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)[0]?.how).toBe('stopped');
  const results = box.bodies('command.result').filter(({ id }) => id === stop);
  expect(results.map(({ state }) => state)).toEqual(['started', 'done']);
  box.command('session.send', args, { ...by, to: session });
  await hand.gave(2);
  expect(box.bodies('msg.user', session).map(({ from }) => from)).toEqual([by.by, by.by]);
  const asked = box.store.command(stop)?.body;
  expect([asked?.by.startsWith('app:'), asked?.args]).toEqual([true, { turn }]);
  const up = box.command('session.send', args, { by: `session:${session}`, term: 1, to: lead });
  expect(box.result(up)?.code).toBe('not_allowed');
});
