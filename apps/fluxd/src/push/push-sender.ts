import type { PushNotice } from '@flux/protocol';

import { encryptPush } from './encrypt-push.ts';
import type { PushOutcome, PushPost } from './post-push.ts';
import type { PushFile, Send } from './push-file.ts';
import { pushKeys } from './push-keys.ts';
import type { PushTargets } from './push-targets.ts';

export interface PushSenderOptions {
  file: Pick<PushFile, 'begin' | 'again' | 'over'>;
  targets: PushTargets;
  // Never rejects.
  post: (post: PushPost) => Promise<PushOutcome>;
  now: () => number;
}

export interface PushSender {
  // Tries it once, or gives it up after a few tries.
  start: (one: Send, notice: PushNotice) => void;
  // Until all that is being sent now has an answer.
  idle: () => Promise<void>;
}

const minute = 60_000;
// Longer than one try can take.
const oneTry = minute;
const afterTry = [minute / 2, 2 * minute, 8 * minute];
const longestWait = 60 * minute;
// Each message is as large as every other, whatever it says.
const size = 2048;

// A later thing about the session may have taken the place of this one meanwhile, and then nothing
// here finds it.
const settle = (
  { file, targets, now }: PushSenderOptions,
  one: Send,
  endpoint: string,
  outcome: PushOutcome,
): void => {
  const wait = afterTry[one.tries];
  if (outcome.came !== 'later' || wait === undefined) file.over(one);
  else file.again(one, now() + Math.min(Math.max(wait, outcome.after ?? 0), longestWait));
  if (outcome.came === 'gone') targets.gone(one.app, endpoint);
};

// Sends what was judged, one message to one app, and tries again later if that may help.
export const pushSender = (options: PushSenderOptions): PushSender => {
  const { file, targets, post, now } = options;
  const sending = new Set<Promise<void>>();

  const send = async (one: Send, notice: PushNotice): Promise<void> => {
    const [goal, key] = [targets.goals().get(one.app), targets.key()];
    if (goal === undefined || key === undefined) {
      file.over(one);
      return;
    }
    const { endpoint } = goal;
    const text = Buffer.from(JSON.stringify(notice));
    const outcome = await post({
      endpoint,
      authorization: pushKeys.authorization(key, endpoint, now()),
      body: encryptPush({ ...goal, text, size }),
    });
    settle(options, one, endpoint, outcome);
  };

  const follow = async (one: Send, notice: PushNotice): Promise<void> => {
    try {
      await send(one, notice);
    } catch {
      // It is due again after `oneTry`, a few times at most.
    }
  };

  return {
    start: (one, notice) => {
      // The last try may have been cut off, and then nobody has counted it out.
      if (one.tries > afterTry.length) {
        file.over(one);
        return;
      }
      // On the disk before anything leaves, so it is never tried without end.
      file.begin(one, now() + oneTry);
      const done = follow(one, notice);
      sending.add(done);
      void done.finally(() => {
        sending.delete(done);
      });
    },
    idle: async () => {
      await Promise.all(sending);
    },
  };
};
