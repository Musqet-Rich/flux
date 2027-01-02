import { expect, test } from 'vitest';

import { checkApp } from '../test/check-app.ts';
import { echoAgent } from '../test/echo-agent.ts';
import { runs } from '../test/runs.ts';
import { signIns } from '../test/sign-ins.ts';
import { wholeBox } from '../test/whole-box.ts';
import type { SignInFound } from './agent/agent.ts';

// All of it writes to a real disk, which other programs may keep busy.
const patience = 90_000;

test(
  'who signed in since the start of fluxd is there as soon as an app asks for it',
  async () => {
    const whole = await wholeBox();
    let time = Date.UTC(2027, 0, 2);
    let found: SignInFound = signIns.nobody;
    let looks = 0;
    const signIn = (): Promise<SignInFound> => {
      looks += 1;
      return Promise.resolve(found);
    };
    await whole.start({ ...runs({ ...echoAgent, signIn }), now: () => time });
    const app = await checkApp(whole);
    const states = async (): Promise<unknown[]> => {
      const all = await app.ask('values.list', {});
      return all
        .flatMap(({ entries }) => entries)
        .map((text) => JSON.parse(text) as { kind: string; body: object })
        .filter(({ kind }) => kind === 'account.state')
        .map(({ body }) => body);
    };
    await expect.poll(() => looks).toBe(1);
    expect(await states()).toEqual([]);
    found = signIns.subscription;
    // So soon only whoever asks gets another look.
    time += 30_000;
    expect(await app.ask('account.look', {})).toEqual([{ at: time }]);
    // What is news was there before the answer.
    expect(await states()).toMatchObject([
      { account: signIns.idOf(signIns.subscription), signedIn: true },
    ]);
    expect(looks).toBe(2);
    expect(whole.said).toEqual([]);
  },
  patience,
);
