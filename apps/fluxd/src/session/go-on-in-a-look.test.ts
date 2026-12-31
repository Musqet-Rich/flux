import { expect, test } from 'vitest';

import { rounds } from '../../test/rounds.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { SignInFound } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

test('without a sign-in each "Go on" brings one more look at most, and no turn', async () => {
  const looks: PromiseWithResolvers<SignInFound>[] = [];
  const signIn = (): Promise<SignInFound> => {
    const look = Promise.withResolvers<SignInFound>();
    looks.push(look);
    return look.promise;
  };
  const box = await runningBox({ ...scriptedAgent(() => []), signIn });
  const { session } = box.open('one');
  const answered = async (count: number): Promise<void> => {
    await box.until(() => looks.length === count);
    looks.at(-1)?.resolve(signIns.nobody);
    await rounds(20);
  };
  await answered(1);
  for (let at = 0; at < 4; at += 1) box.command('session.continue', {}, { to: session });
  await answered(2);
  await answered(3);
  expect(looks).toHaveLength(3);
  expect(box.bodies('turn.ended', session)).toEqual([]);
  expect(box.state(session)).toMatchObject({ run: 'waiting_for_account', why: 'no_account' });
});
