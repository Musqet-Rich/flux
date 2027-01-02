import { expect, onTestFinished, test } from 'vitest';

import { BOX, boxLog } from '../test/box-log.ts';
import { hereWith } from '../test/here-with.ts';
import { signIns } from '../test/sign-ins.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { AccountWishes } from './account-wishes.ts';
import { AccountLooks } from './account-looks.ts';
import type { SignInFound } from './agent/agent.ts';
import { NoSignInAnswerError } from './agent/no-sign-in-answer-error.ts';
import { scriptedAgent } from './agent/scripted-agent.ts';

const second = 1000;
const subscription = (): Promise<SignInFound> => Promise.resolve(signIns.subscription);

test('while there is no answer the looks come ever more seldom, and never say signed out', async () => {
  let time = 1000;
  let answer = subscription;
  let looks = 0;
  const now = (): number => time;
  const { store } = boxLog(await tempFolder(), now);
  onTestFinished(store.close);
  const signIn = (): Promise<SignInFound> => {
    looks += 1;
    return answer();
  };
  const accounts = new AccountLooks({
    ...hereWith({ ...scriptedAgent(() => []), signIn }),
    log: store,
    box: BOX,
    now,
    reposFolder: '/',
    hasApp: () => false,
    accountWishes: new AccountWishes(),
    trouble: () => {},
  });
  // So many looks there were after that time, and the last of them is over.
  const after = async (seconds: number): Promise<number> => {
    time += seconds * second;
    accounts.tick();
    for (let round = 0; round < 20; round += 1) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- all that is put off is put off by these
      await Promise.resolve();
    }
    return looks;
  };
  expect(await after(0)).toBe(1);
  answer = () => Promise.reject(new NoSignInAnswerError());
  void accounts.ask();
  expect(await after(30)).toBe(2);
  const passed = [30, 60, 120, 240, 480, 960, 1920, 3600, 3600];
  for (const [at, seconds] of passed.entries()) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    expect(await after(seconds - 5)).toBe(2 + at);
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    expect(await after(5)).toBe(3 + at);
  }
  const states = store.values('account.state').map(({ body }) => body.signedIn);
  expect(states).toEqual([true]);
  answer = subscription;
  expect(await after(3600)).toBe(3 + passed.length);
  expect(await after(3600)).toBe(3 + passed.length);
});
