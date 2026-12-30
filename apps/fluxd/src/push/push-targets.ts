import type { PushKey, PushSignUp } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import type { Members } from '../members/members.ts';
import type { PushFile } from './push-file.ts';
import { pushKeys } from './push-keys.ts';

export interface PushTargetsOptions {
  store: LogStore;
  members: Members;
  file: Pick<PushFile, 'removed' | 'addRemoved'>;
}

export type Goal = Omit<PushSignUp, 'key'>;

export interface PushTargets {
  // The key in force, if an app has ever asked for one.
  key: () => PushKey | undefined;
  makeKey: () => PushKey;
  // Where each app gets its notifications, of those that do.
  goals: () => Map<string, Goal>;
  // `null` signs it off.
  set: (app: string, goal: Goal | null) => void;
  // The push service says that nobody gets anything there any more.
  gone: (app: string, endpoint: string) => void;
  // Makes the key anew if a full box was removed since (3-security, 3.3 step 5). Nobody else ever
  // had it.
  renew: () => void;
}

// Who gets notifications, and the key they are signed with. Both are in the log, for full boxes
// only.
export const pushTargets = ({ store, members, file }: PushTargetsOptions): PushTargets => {
  const key = (): PushKey | undefined => store.values('push.key')[0]?.body;
  const makeKey = (): PushKey => {
    const made = pushKeys.make();
    store.append([{ kind: 'push.key', body: made }]);
    return made;
  };
  // One that signed up with an older key gets nothing with this one, until it signs up again.
  const goals = (): Map<string, Goal> => {
    const since = store.values('push.key')[0]?.stamp ?? Infinity;
    const all = store.values('push.target').flatMap(({ body: { app, target }, stamp }) => {
      const isGood = stamp > since && members.standing(app) === 'served';
      return target !== null && isGood ? [[app, target] as const] : [];
    });
    return new Map(all);
  };
  const set = (app: string, target: Goal | null): void => {
    store.append([{ kind: 'push.target', body: { app, target } }]);
  };
  return {
    key,
    makeKey,
    goals,
    set,
    gone: (app, endpoint) => {
      if (goals().get(app)?.endpoint === endpoint) set(app, null);
    },
    renew: () => {
      const known = file.removed();
      const fresh = members
        .all()
        .filter(
          ({ id, type, standing }) => type === 'full' && standing === 'removed' && !known.has(id),
        )
        .map(({ id }) => id);
      if (fresh.length === 0) return;
      // The key first. If this is cut off in between, it is made anew once more, which harms less
      // than not at all.
      if (key() !== undefined) makeKey();
      file.addRemoved(fresh);
    },
  };
};
