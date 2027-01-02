import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { payingBox, waits } from '../../test/paying-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { accountNow } from './account-now.ts';

const now = (): number => 1000;

test('a key that ran out and was agreed to again is not said to be used', async () => {
  const found = signIns.and(signIns.key);
  const { box } = await payingBox(found);
  const { session } = box.open('one');
  await waits(box, session, 'sign_in');
  // So that only the look at the start could write something.
  await box.sessions.close();
  const [asked] = signIns.answer(box, session, null);
  const account = `${BOX}.${String(asked?.id)}`;
  box.store.append([
    { kind: 'account.state', body: { account, signedIn: true, outUntil: 5000, readAt: 1000 } },
  ]);
  signIns.answer(box, session, 'use');
  const agent = scriptedAgent(() => [], { signIn: () => found });
  const parts = { log: box.store, box: BOX, now, reposFolder: '/', signIn: () => ({ env: {} }) };
  expect(await accountNow({ agent, ownModel: 'large' }, parts)).toEqual({
    entries: [],
    isKnown: true,
  });
});
