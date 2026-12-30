import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { teamWorld } from '../../test/team-world.ts';
import type { Draft } from '../log/log-store.ts';
import { openedBefore } from './opened-before.ts';

const told = 'In that turn you had asked for these sessions already';

test('one that is still to be opened is named as such', async () => {
  const { log, add } = await teamWorld();
  const lead = add('lead');
  const args = { agent: 'claude', title: 'One', message: { text: 'Do this.' }, reportsTo: lead };
  const order = {
    id: 'a',
    to: BOX,
    name: 'session.open',
    args,
    by: `session:${lead}`,
    until: 2000,
  };
  const drafts: Draft[] = [
    { kind: 'command', body: order },
    { kind: 'command', body: { ...order, id: 'b', name: 'session.stop', args: { turn: 't' } } },
  ];
  log.append(drafts);
  const text = `${told}, so do not open them a second time: "One" (asked for, and opened as soon as this box can).`;
  expect(openedBefore(log, lead, 'turn')).toBe(text);
  log.append([{ kind: 'command.result', body: { id: 'a', state: 'started' } }]);
  expect(openedBefore(log, lead, 'turn')).toBe(text);
  expect(openedBefore(log, add('other'), 'turn')).toBeUndefined();
});
