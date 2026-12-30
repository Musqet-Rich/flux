import { expect } from 'vitest';

import type { Agent, SignInFound } from '../src/agent/agent.ts';
import type { Script } from '../src/agent/script.ts';
import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import { SignInChangedError } from '../src/agent/sign-in-changed-error.ts';
import { runningBox } from './running-box.ts';
import { signIns } from './sign-ins.ts';
import type { BoxOptions, RunningBox } from './start-box.ts';
import { type WatchedAgent, watchedAgent } from './watched-agent.ts';

export interface PayingBox extends WatchedAgent {
  readonly box: RunningBox;
  // What the next looks find.
  readonly finds: (found: SignInFound) => void;
  readonly looks: () => number;
  // Moves its clock.
  readonly pass: (time: number) => void;
}

// A box whose agent finds these sign-ins, and with a clock that stands still.
export const payingBox = async (
  first: SignInFound | 'no answer',
  script: Script = () => [],
  options: Pick<BoxOptions, 'newId'> = {},
): Promise<PayingBox> => {
  let found = first;
  let looks = 0;
  let time = 1000;
  const signIn = (): SignInFound | 'no answer' => {
    looks += 1;
    return found;
  };
  const agent = watchedAgent(scriptedAgent(script, { signIn }));
  const box = await runningBox(agent.watched, { now: () => time, ...options });
  return {
    ...agent,
    box,
    finds: (next) => {
      found = next;
    },
    looks: () => looks,
    pass: (more) => {
      time += more;
    },
  };
};

// Its sign-in has changed by the time it starts, at each of these tries.
export const changingAgent = (
  isChanged: (attempt: number) => boolean,
  script: Script = () => [],
): Agent & { tries: () => number } => {
  const agent = scriptedAgent(script, { signIn: () => signIns.and(signIns.repoKey) });
  let tries = 0;
  return {
    ...agent,
    tries: () => tries,
    start: (options) => {
      tries += 1;
      return isChanged(tries)
        ? Promise.reject(new SignInChangedError(signIns.repoKey.name))
        : agent.start(options);
    },
  };
};

// Until its message waits for something else than a turn before it.
export const waits = async (box: RunningBox, session: string, why: string): Promise<void> => {
  await box.until(() => box.state(session)?.why === why);
  expect(box.queue(session)).toMatchObject([{ status: 'waiting' }]);
  expect(box.state(session)?.doing).toBe('none');
};
