import type { CommandArgs, CommandName } from '@flux/protocol';
import { expect, test } from 'vitest';

import { teamWorld } from '../../test/team-world.ts';
import type { Draft } from '../log/log-store.ts';
import { askedBefore } from './asked-before.ts';
import { withdrawnBefore } from './withdrawn-before.ts';

const result = (id: string, state: string, inTime?: boolean): Draft => ({
  kind: 'command.result',
  body: { id, state, ...(inTime !== undefined && { answer: { inTime } }) },
});

test('each is named with what came of it, and of very many the last twenty', async () => {
  const { log, add } = await teamWorld();
  const lead = add('lead');
  const web = add('web', lead);
  const asked = <K extends CommandName>(id: string, name: K, args: CommandArgs[K]): Draft => ({
    kind: 'command',
    body: { id, to: web, name, args, by: `session:${lead}`, until: 2000 },
  });
  const cancel = (id: string, command: string): Draft => asked(id, 'cancel', { command });
  log.append([
    // Of the same turn, so what came of it is told with the order.
    asked('new', 'session.send', { message: { text: 'Do this' }, mode: 'queue' }),
    cancel('z', 'new'),
    result('z', 'done', true),
    cancel('a', 'one'),
    result('a', 'done', true),
    cancel('b', 'two'),
    result('b', 'done', false),
    cancel('c', 'three'),
    result('c', 'refused'),
    cancel('d', 'four'),
  ]);
  const to = `to "web" id ${web}`;
  const all = `In that turn you had asked to withdraw these orders: one ${to} (withdrawn, its agent never got it), two ${to} (too late, its agent was given it already), three ${to} (refused, so it still stands), four ${to} (to be taken back as soon as this box can).`;
  expect(withdrawnBefore(log, lead, 'turn')).toBe(all);
  expect(askedBefore(log, lead, 'turn')).toContain(all);
  expect(withdrawnBefore(log, web, 'turn')).toBeUndefined();
  log.append(Array.from({ length: 20 }, (_, at) => cancel(`e${String(at)}`, `old${String(at)}`)));
  expect(withdrawnBefore(log, lead, 'turn')).toContain(', and 4 before those.');
});
