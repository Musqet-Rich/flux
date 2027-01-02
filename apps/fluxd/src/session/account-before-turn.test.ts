import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { payingBox, waits } from '../../test/paying-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import { accountNow } from './account-now.ts';

const other = {
  ...signIns.subscription,
  account: { ...signIns.subscription.account, email: 'other@example.invalid' },
};

// An app shows the account that was found at the start as the one that pays.
test('another account than the one found at the start is asked about once, before the first turn', async () => {
  const { box, watched, starts, finds } = await payingBox(signIns.subscription);
  const parts = { log: box.store, box: BOX, now: () => 1000, reposFolder: '/' };
  const here = { agent: watched, ownModel: 'large' };
  const { entries } = await accountNow(here, { ...parts, signIn: () => ({ env: {} }) });
  box.store.append(entries);
  finds(other);
  const { session } = box.open('one');
  await waits(box, session, 'other_account');
  expect(starts).toEqual([]);
  signIns.pick(box, signIns.idOf(other));
  box.sessions.look();
  await box.turns(session, 1);
  box.send(session, 'two');
  await box.turns(session, 2);
  expect(
    box.bodies('session.state', session).filter(({ why }) => why === 'other_account'),
  ).toHaveLength(1);
});
