import { expect, test } from 'vitest';

import { teamWorld } from '../../test/team-world.ts';
import type { Draft } from '../log/log-store.ts';
import { askedBefore } from './asked-before.ts';
import { sentBefore } from './sent-before.ts';

const told = 'In that turn you had given these orders already, so do not give them a second time: ';

test('one that is still to be delivered is named as such, and of very many the last twenty', async () => {
  const { log, add } = await teamWorld();
  const lead = add('lead');
  const web = add('web', lead);
  const sent = (id: string): Draft => ({
    kind: 'command',
    body: {
      id,
      to: web,
      name: 'session.send',
      args: { message: { text: `Do ${id}.` }, mode: 'steer' },
      by: `session:${lead}`,
      until: 2000,
    },
  });
  expect(sentBefore(log, lead, 'turn')).toBeUndefined();
  expect(askedBefore(log, lead, 'turn')).toBeUndefined();
  log.append([sent('a')]);
  const text = `${told}"Do a" to "web" id ${web} (saved, and delivered as soon as this box can).`;
  expect(sentBefore(log, lead, 'turn')).toBe(text);
  log.append([{ kind: 'command.result', body: { id: 'a', state: 'started' } }]);
  expect(askedBefore(log, lead, 'turn')).toBe(text);
  log.append(Array.from({ length: 21 }, (_, at) => sent(`b${String(at)}`)));
  expect(sentBefore(log, lead, 'turn')).toMatch(
    /a second time: "Do b1" to .*, "Do b20" to .*, and 2 before those\.$/u,
  );
});
