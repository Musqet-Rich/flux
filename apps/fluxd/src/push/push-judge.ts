import { sessionRows } from '../answers/session-rows.ts';
import type { LogStore } from '../log/log-store.ts';
import { settingOf } from '../session/setting-of.ts';
import { judgePush } from './judge-push.ts';
import type { OneTrouble } from './one-trouble.ts';
import type { Noticed, PushFile } from './push-file.ts';
import { seeSession } from './see-session.ts';
import { stuckKey } from './stuck-key.ts';
import type { StuckRings } from './stuck-rings.ts';
import { whoseItIs } from './whose-it-is.ts';

export interface PushJudgeOptions {
  // This box.
  self: string;
  store: LogStore;
  file: Pick<PushFile, 'reason' | 'notice'>;
  rings: Pick<StuckRings, 'judge'>;
  trouble: OneTrouble;
  now: () => number;
}

export interface PushJudge {
  // What is to be sent about what was noticed, as everything is now.
  judge: (one: Noticed) => ReturnType<typeof judgePush>;
  // Nothing was. A manager that gets something by now, or that nobody was to hear of, can be stuck again.
  forget: (one: Noticed) => void;
}

export const pushJudge = (options: PushJudgeOptions): PushJudge => {
  const { self, store, file, rings, trouble, now } = options;
  return {
    judge: ({ session, since }) => {
      const setting = settingOf(store, { sort: 'notifications' });
      if (setting === null) return 'nothing';
      const manager = stuckKey.managerOf(session);
      if (manager !== undefined) return rings.judge(manager, setting, now());
      const [row] = sessionRows(store, session);
      if (!row?.state) return 'nothing';
      if (seeSession.reasonOf(store, session, row.state) !== file.reason(session)) return 'nothing';
      const whose = whoseItIs(store, row);
      const verdict = judgePush(row, { self, since, whose, setting, now: now() });
      if (typeof verdict === 'string') return verdict;
      if ((trouble.teller(row) ?? session) !== session) return 'nothing';
      trouble.tells(row);
      return verdict;
    },
    forget: (one) => {
      if (stuckKey.managerOf(one.session) !== undefined) file.notice(one, null, '');
    },
  };
};
