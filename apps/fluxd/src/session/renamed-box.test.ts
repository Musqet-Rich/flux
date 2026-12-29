import { settings } from '@flux/protocol';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { payingBox, waits } from '../../test/paying-box.ts';
import { signIns } from '../../test/sign-ins.ts';

test('another name for the box is no answer about an account that ran out', async () => {
  const { box, looks } = await payingBox(signIns.subscription, () => [
    { do: 'end-turn', as: { how: 'out', why: 'limit', reason: 'No more.' } },
  ]);
  const { session } = box.open('one');
  await box.turns(session, 1);
  box.send(session, 'two');
  // By the time that another session has looked and waits, all before it have looked as well.
  await waits(box, box.open('other').session, 'no_account');
  const before = looks();
  const name = settings.writeName({ sort: 'name', box: BOX });
  box.store.append([{ kind: 'setting', body: { name, value: 'Harbour' } }]);
  box.sessions.look();
  await waits(box, box.open('last').session, 'no_account');
  expect(looks()).toBe(before + 1);
});
