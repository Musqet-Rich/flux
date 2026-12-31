import type { PushNotice } from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { settingOf } from '../session/setting-of.ts';
import { openLimit } from '../team/open-limit.ts';
import { isQuiet } from './is-quiet.ts';
import type { Noticed, PushFile } from './push-file.ts';

export interface BoxNoticesOptions {
  // This box.
  readonly self: string;
  readonly store: LogStore;
  readonly file: Pick<PushFile, 'reason' | 'notice'>;
  readonly now: () => number;
}

export interface BoxNotices {
  // Notices what has begun with this box.
  readonly see: () => void;
  // What is to be sent of it, as `judgePush` says it. `null`: this is not about the box.
  readonly judge: (one: Noticed) => 'nothing' | 'wait' | PushNotice | null;
}

// Under which name the file keeps each. No session is called so.
const about = {
  'box:disk': {
    field: 'diskLow',
    title: 'Little disk space',
    text: 'The disk of your box is nearly full. Make room there, or Flux can soon write nothing more.',
  },
  'box:opens': {
    field: 'opensRefused',
    title: 'No more new sessions',
    text: `Your agents have opened ${String(openLimit.most)} sessions within 24 hours, so they may open no more for now. You still can.`,
  },
} as const;

const isKey = (key: string): key is keyof typeof about => Object.hasOwn(about, key);

// What the operator should know of the box as a whole: once each time that it begins (3-security, 3.8).
export const boxNotices = ({ self, store, file, now }: BoxNoticesOptions): BoxNotices => {
  const sinceOf = (key: keyof typeof about): number | undefined =>
    store.values('box.info').find(({ log }) => ids.boxOf(log) === self)?.body[about[key].field] ??
    undefined;
  return {
    see: () => {
      for (const key of Object.keys(about).filter((one) => isKey(one))) {
        const since = sinceOf(key);
        if (since === undefined || file.reason(key) === String(since)) continue;
        file.notice({ session: key, since }, now(), String(since));
      }
    },
    judge: ({ session: key, since }) => {
      if (!isKey(key)) return null;
      const setting = settingOf(store, { sort: 'notifications' });
      if (setting?.['needs-you'] !== true || sinceOf(key) !== since) return 'nothing';
      if (isQuiet(setting, now())) return 'wait';
      const { title, text } = about[key];
      return { title, text, tag: key };
    },
  };
};
