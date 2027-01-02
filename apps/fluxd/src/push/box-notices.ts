import { ids } from '@flux/protocol';

import { settingOf } from '../session/setting-of.ts';
import { openLimit } from '../team/open-limit.ts';
import { type AccountNotice, accountNotice } from './account-notice.ts';
import { isQuiet } from './is-quiet.ts';
import { type EndsOptions, signInEnds } from './sign-in-ends.ts';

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
export const boxNotices = (options: EndsOptions): AccountNotice => {
  const { self, store, file, now } = options;
  const ofAccount = accountNotice(options);
  const ofSignIn = signInEnds(options);
  const both = [ofAccount, ofSignIn];
  const sinceOf = (key: keyof typeof about): number | undefined =>
    store.values('box.info').find(({ log }) => ids.boxOf(log) === self)?.body[about[key].field] ??
    undefined;
  return {
    isTold: ofAccount.isTold,
    see: (sessions) => {
      for (const one of both) one.see(sessions);
      for (const key of Object.keys(about).filter((one) => isKey(one))) {
        const since = sinceOf(key);
        if (since === undefined || file.reason(key) === String(since)) continue;
        file.notice({ session: key, since }, now(), String(since));
      }
    },
    judge: (one) => {
      const { session: key, since } = one;
      if (!isKey(key)) return ofAccount.judge(one) ?? ofSignIn.judge(one);
      const setting = settingOf(store, { sort: 'notifications' });
      if (setting?.['needs-you'] !== true || sinceOf(key) !== since) return 'nothing';
      if (isQuiet(setting, now())) return 'wait';
      const { title, text } = about[key];
      return { title, text, tag: key };
    },
    forget: (one) => {
      for (const { forget } of both) forget(one);
    },
    came: (one) => {
      for (const { came } of both) came(one);
    },
    dropped: (one) => {
      for (const { dropped } of both) dropped(one);
    },
  };
};
