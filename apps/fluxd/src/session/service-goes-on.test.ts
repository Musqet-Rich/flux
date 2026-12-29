import { expect, test } from 'vitest';

import { payingBox } from '../../test/paying-box.ts';
import { signIns } from '../../test/sign-ins.ts';

const MINUTE = 60_000;

test('a turn the service failed is tried again only once the person lets it go on', async () => {
  const as = { how: 'out', why: 'service', reason: 'No more.' } as const;
  const ends = [{ do: 'end-turn', as } as const];
  const { box, looks, pass } = await payingBox(signIns.subscription, () => ends.splice(0));
  const { session } = box.open('one');
  await box.turns(session, 1);
  pass(60 * MINUTE);
  box.sessions.look();
  expect(looks()).toBe(1);
  box.command('session.continue', {}, { to: session });
  await box.turns(session, 2);
  expect(box.state(session)).toMatchObject({ run: 'finished' });
});
