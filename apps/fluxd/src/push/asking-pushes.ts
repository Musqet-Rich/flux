import type { FrameError, PushSignUp } from '@flux/protocol';

import type { Methods } from '../answers/reading.ts';
import { refusal } from '../answers/refusal.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import { encryptPush } from './encrypt-push.ts';
import { publicAddress } from './public-address.ts';
import { PushError } from './push-error.ts';
import type { Goal, PushTargets } from './push-targets.ts';

interface Refused {
  error: FrameError;
}

const canBeUsed = (goal: Goal): boolean => {
  if (!publicAddress.isPossible(goal.endpoint)) return false;
  try {
    encryptPush({ ...goal, text: Buffer.from('x') });
    return true;
  } catch (error) {
    if (error instanceof PushError) return false;
    throw error;
  }
};

const written = <A>(write: () => A): A | Refused => {
  try {
    return write();
  } catch (error) {
    if (!(error instanceof DiskFullError)) throw error;
    return refusal('disk_full', 'the disk of this box is full');
  }
};

const signUp = (
  { key, goals, set }: PushTargets,
  app: string,
  { key: madeWith, endpoint, p256dh, auth }: PushSignUp,
): { parts: [Record<string, unknown>] } | Refused => {
  if (madeWith !== key()?.public) return refusal('not_found', 'the key is another one now');
  const goal = { endpoint, p256dh, auth };
  if (!canBeUsed(goal)) return refusal('bad_request', 'nothing can be sent there');
  return written(() => {
    const now = goals().get(app);
    // It may ask at every start.
    const isSame = now?.endpoint === endpoint && now.p256dh === p256dh && now.auth === auth;
    if (!isSame) set(app, goal);
    return { parts: [{}] };
  });
};

// What an app can ask about its own notifications, and never about those of another.
export const askingPushes = (targets: PushTargets, app: string): Methods => ({
  'push.key': () =>
    written(() => {
      const { public: key } = targets.key() ?? targets.makeKey();
      return { parts: [{ key, endpoint: targets.goals().get(app)?.endpoint ?? null }] };
    }),
  'push.target': ({ target }) => {
    if (target !== null) return signUp(targets, app, target);
    return written(() => {
      targets.set(app, null);
      return { parts: [{}] };
    });
  },
});
