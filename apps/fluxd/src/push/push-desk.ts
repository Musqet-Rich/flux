import type { KnownEntry, SessionState } from '@flux/protocol';

import { sessionRows } from '../answers/session-rows.ts';
import type { LogStore } from '../log/log-store.ts';
import { settingOf } from '../session/setting-of.ts';
import { judgePush } from './judge-push.ts';
import type { Noticed, PushFile } from './push-file.ts';
import type { PushSenderOptions } from './push-sender.ts';
import { pushSender } from './push-sender.ts';

export interface PushDeskOptions extends PushSenderOptions {
  // This box.
  self: string;
  store: LogStore;
  file: PushFile;
}

export interface PushDesk {
  // Sees what has become of these sessions, or of all.
  see: (sessions?: Iterable<string>) => void;
  // Does what is due. What it sends goes on after it.
  work: () => void;
  // Until all that is being sent now has an answer.
  idle: () => Promise<void>;
}

const minute = 60_000;
// An app that shows the session says by then that it was seen.
const untilSeen = 5000;
// What is older when this box learns of it is no news any more (3-security, 3.8).
const news = 10 * minute;

// `since` moves only with `run`. A session that needs its person can come to need something else
// without a turn in between, as when a sign-in changed, and that is news too.
const reasonOf = ({ since, why }: SessionState): string => `${String(since)} ${why ?? ''}`;

const seeOne = (
  { file, now }: Pick<PushDeskOptions, 'file' | 'now'>,
  { session, body, stamp }: Extract<KnownEntry, { kind: 'session.state' }>,
): void => {
  const { run, since } = body;
  if (session === undefined || typeof since !== 'number') return;
  if (run !== 'needs_you' && run !== 'finished') return;
  const [reason, before] = [reasonOf(body), file.reason(session)];
  if (before === reason) return;
  // Who saw what it needed before has not seen this.
  const from = before?.startsWith(`${String(since)} `) === true ? stamp : since;
  const isNews = now() - from <= news;
  file.notice({ session, since: from }, isNews ? now() + untilSeen : null, reason);
};

// Notices what the sessions of this box need, and tells the apps that signed up (3-security, 3.8).
// Everything is judged again right before it is sent, so nothing goes out about what is over.
export const pushDesk = ({ self, store, ...options }: PushDeskOptions): PushDesk => {
  const { file, targets, now } = options;
  const sender = pushSender(options);

  const judge = ({ session, since }: Noticed): ReturnType<typeof judgePush> => {
    const [row] = sessionRows(store, session);
    const setting = settingOf(store, { sort: 'notifications' });
    if (!row?.state || setting === null) return 'nothing';
    if (reasonOf(row.state) !== file.reason(session)) return 'nothing';
    return judgePush(row, { self, since, setting, now: now() });
  };

  return {
    see: (sessions) => {
      const states =
        sessions === undefined
          ? store.values('session.state')
          : [...sessions].flatMap((session) => store.values('session.state', session));
      for (const state of states) seeOne(options, state);
    },
    work: () => {
      targets.renew();
      for (const one of file.toJudge(now())) {
        const verdict = judge(one);
        if (verdict === 'wait') file.wait(one, now() + minute);
        else file.settle(one, verdict === 'nothing' ? [] : [...targets.goals().keys()], now());
      }
      for (const one of file.toSend(now())) {
        const verdict = judge(one);
        if (verdict === 'nothing') file.over(one);
        else if (verdict === 'wait') file.again(one, now() + minute);
        else sender.start(one, verdict);
      }
    },
    idle: sender.idle,
  };
};
