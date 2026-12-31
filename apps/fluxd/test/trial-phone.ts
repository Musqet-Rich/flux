import type { PushNotice } from '@flux/protocol';
import { join } from 'node:path';

import { pushDesk } from '../src/push/push-desk.ts';
import { pushFile } from '../src/push/push-file.ts';
import { pushKeys } from '../src/push/push-keys.ts';
import type { PushTargets } from '../src/push/push-targets.ts';
import type { Patience } from '../src/team/patience.ts';
import { BOX } from './box-log.ts';
import { type PretendBrowser, pretendBrowser } from './pretend-browser.ts';
import type { RunningBox } from './start-box.ts';

export interface Ring {
  readonly at: number;
  readonly notice: PushNotice;
}

export interface TrialPhone {
  // All that it ever showed.
  readonly rings: readonly Ring[];
  // What tells it things in one fluxd, on its log.
  readonly open: (box: Pick<RunningBox, 'folder' | 'store'>, patience: Patience) => PhoneLine;
}

export interface PhoneLine {
  // To be called all the time.
  readonly look: () => void;
  readonly close: () => Promise<void>;
}

// Nobody else signs up.
const onlyThis = ({ p256dh, auth }: PretendBrowser): PushTargets => {
  const key = pushKeys.make();
  const goal = { endpoint: 'https://push.example.net/phone', p256dh, auth };
  return {
    key: () => key,
    makeKey: () => key,
    goals: () => new Map([['phone', goal]]),
    set: () => {},
    gone: () => {},
    renew: () => {},
  };
};

// A phone of the operator that is always in reach, as `pushes.ts` tells it things, by the clock of a trial.
export const trialPhone = (now: () => number): TrialPhone => {
  const rings: Ring[] = [];
  const browser = pretendBrowser();
  const targets = onlyThis(browser);
  const open: TrialPhone['open'] = ({ folder, store }, patience) => {
    const file = pushFile(join(folder, 'push.db'));
    const desk = pushDesk({
      self: BOX,
      store,
      patience,
      file,
      targets,
      now,
      post: ({ body }) => {
        rings.push({ at: now(), notice: browser.read(body) });
        return Promise.resolve({ came: 'sent' });
      },
    });
    const changed = { states: new Set<string>(), notes: new Set<string>() };
    const unwatch = store.watch(({ kinds, sessions }) => {
      for (const one of sessions) {
        if (kinds.has('session.state')) changed.states.add(one);
        if (kinds.has('note')) changed.notes.add(one);
      }
    });
    desk.see();
    return {
      look: () => {
        desk.see({ states: [...changed.states], notes: [...changed.notes] });
        changed.states.clear();
        changed.notes.clear();
        desk.work();
      },
      close: async () => {
        unwatch();
        await desk.idle();
        file.close();
      },
    };
  };
  return { rings, open };
};
