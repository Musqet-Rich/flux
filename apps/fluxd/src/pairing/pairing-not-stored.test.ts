import { expect, test, vi } from 'vitest';

import { pairingWorld } from '../../test/pairing-world.ts';
import { phone } from '../../test/phone.ts';
import { queue } from '../../test/queue.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import type { News } from '../members/member-news.ts';
import { NotStoredError } from '../members/not-stored-error.ts';
import { pairingDesk } from './pairing-desk.ts';
import type { Outcome, Question } from './pairing-screen.ts';

test('a removal that could not be stored with it is told to the others all the same', async () => {
  const world = await pairingWorld(await tempFolder());
  const { members } = world.box;
  const tell = vi.fn<(news: News) => void>();
  const desk = pairingDesk(world.box.id, { own: world.box.pair, members, tell, joined: () => {} });
  const over = vi.fn<(outcome: Outcome) => void>();
  const questions = queue<Question>();
  const pairing = desk.open('app', { ask: questions.put, over });
  const one = await phone({ ...world, desk });
  await one.prove({ secret: pairing.secret });
  const { id } = await questions.next();
  vi.spyOn(members, 'add').mockRejectedValueOnce(new NotStoredError(true, undefined, ['gone']));
  await pairing.approve(id);
  expect(tell.mock.calls.map(([news]) => news.for('anybody'))).toEqual([['gone']]);
  expect(over).toHaveBeenCalledExactlyOnceWith({ type: 'ended', why: 'not_stored' });
  world.box.close();
});
