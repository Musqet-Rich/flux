import type { CommandArgs, CommandName } from '@flux/protocol';
import { expect, test } from 'vitest';

import { teamWorld } from '../../test/team-world.ts';
import type { Draft } from '../log/log-store.ts';
import { askedBefore } from './asked-before.ts';
import { updatedBefore } from './updated-before.ts';

const result = (id: string, state: string): Draft => ({
  kind: 'command.result',
  body: { id, state },
});

test('each change is named with what came of it, and of very many the last twenty', async () => {
  const { log, add } = await teamWorld();
  const lead = add('lead');
  const web = add('web', lead);
  const asked = <K extends CommandName>(id: string, name: K, args: CommandArgs[K]): Draft => ({
    kind: 'command',
    body: { id, to: web, name, args, by: `session:${lead}`, until: 2000 },
  });
  log.append([
    asked('a', 'session.stop', { turn: 't' }),
    result('a', 'done'),
    asked('b', 'session.update', { closed: false }),
    result('b', 'refused'),
    asked('c', 'session.update', { title: 'New' }),
    asked('d', 'session.model', { model: 'large' }),
  ]);
  const all = `In that turn you had asked for these changes to your team: stop: "web" id ${web} (done), open: "web" id ${web} (refused, so nothing came of it), rename to "New": "web" id ${web} (to be done as soon as this box can). Look with flux_read how each one stands before you ask for one again.`;
  expect(updatedBefore(log, lead, 'turn')).toBe(all);
  expect(askedBefore(log, lead, 'turn')).toBe(all);
  expect(updatedBefore(log, web, 'turn')).toBeUndefined();
  log.append(
    Array.from({ length: 20 }, (_, at) => asked(`e${String(at)}`, 'session.stop', { turn: 't' })),
  );
  expect(updatedBefore(log, lead, 'turn')).toContain(', and 3 before those. Look');
});
