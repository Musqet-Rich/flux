import { sessionRows } from '../answers/session-rows.ts';
import { settingOf } from '../session/setting-of.ts';
import { judgePush } from './judge-push.ts';
import type { OneTrouble } from './one-trouble.ts';
import type { Noticed } from './push-file.ts';
import { type SaidPushes, saidPushes, type SaidPushesOptions } from './said-pushes.ts';
import { seeSession } from './see-session.ts';
import { stuckKey } from './stuck-key.ts';
import type { StuckRings } from './stuck-rings.ts';
import { whoseItIs } from './whose-it-is.ts';

export interface PushJudgeOptions extends SaidPushesOptions {
  rings: Pick<StuckRings, 'judge'>;
  trouble: OneTrouble;
  said: SaidPushes;
}

export interface PushJudge {
  // What is to be sent about what was noticed, as everything is now.
  judge: (one: Noticed) => ReturnType<typeof judgePush>;
  // Nothing was. A manager that gets something by now, or that nobody was to hear of, can be stuck again.
  forget: (one: Noticed) => void;
}

export const pushJudge = (options: PushJudgeOptions): PushJudge => {
  const { self, store, file, rings, trouble, said, now } = options;
  return {
    judge: ({ session, since }) => {
      const setting = settingOf(store, { sort: 'notifications' });
      if (setting === null) return 'nothing';
      const manager = stuckKey.managerOf(session);
      if (manager !== undefined) return rings.judge(manager, setting, now());
      const speaker = saidPushes.sessionOf(session);
      if (speaker !== undefined) return said.judge(speaker, since, setting);
      const [row] = sessionRows(store, session);
      if (!row?.state) return 'nothing';
      if (seeSession.reasonOf(store, session, row.state) !== file.reason(session)) return 'nothing';
      const whose = whoseItIs(store, row);
      const hasTold = said.toldIn(session, row.state.turn);
      const verdict = judgePush(row, { self, since, whose, setting, hasTold, now: now() });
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
