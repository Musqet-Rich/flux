import type { LogStore } from '../log/log-store.ts';
import { boxNotices } from './box-notices.ts';
import { oneTrouble } from './one-trouble.ts';
import type { Noticed, PushFile } from './push-file.ts';
import { pushJudge } from './push-judge.ts';
import type { PushSenderOptions } from './push-sender.ts';
import { pushSender } from './push-sender.ts';
import { saidPushes } from './said-pushes.ts';
import { seeSession } from './see-session.ts';
import { stuckRings, type StuckRingsOptions } from './stuck-rings.ts';
import { teamLook } from './team-look.ts';

export interface PushDeskOptions extends Omit<PushSenderOptions, 'came'> {
  // This box.
  self: string;
  store: LogStore;
  file: PushFile;
  patience: StuckRingsOptions['patience'];
}

// The sessions that may stand otherwise now, and those with a new word from Flux in their chat.
export interface Changed {
  states: Iterable<string>;
  notes: Iterable<string>;
}

export interface PushDesk {
  // Sees what has become of these sessions, or of all.
  see: (changed?: Changed) => void;
  // Does what is due. What it sends goes on after it.
  work: () => void;
  // Until all that is being sent now has an answer.
  idle: () => Promise<void>;
}

const minute = 60_000;

// Notices what the sessions of this box need, and tells the apps that signed up (3-security, 3.8).
// Everything is judged again right before it is sent, so nothing goes out about what is over.
export const pushDesk = ({ self, store, patience, ...options }: PushDeskOptions): PushDesk => {
  const { file, targets, now } = options;
  const trouble = oneTrouble(store, file);
  const ofBox = boxNotices({ self, store, file, now, targets });
  const sender = pushSender({ ...options, came: ofBox.came });
  const rings = stuckRings({ store, patience, trouble, isTold: ofBox.isTold });
  const said = saidPushes.from({ self, store, file, now });
  const ofSession = pushJudge({ self, store, file, now, rings, trouble, said });
  const judge = (one: Noticed): ReturnType<typeof ofSession.judge> =>
    ofBox.judge(one) ?? ofSession.judge(one);

  const see = (sessions: Iterable<string>): void => {
    for (const session of sessions)
      for (const state of store.values('session.state', session))
        seeSession.see({ store, file, now }, state);
  };
  const teams = teamLook({ store, file, now, see, stuck: rings.now });

  return {
    see: (changed) => {
      const all = changed
        ? []
        : store.values('session.state').flatMap(({ session }) => session ?? []);
      see(changed?.states ?? all);
      ofBox.see(changed?.states ?? all);
      for (const session of changed?.notes ?? all) said.see(session);
    },
    work: () => {
      targets.renew();
      ofBox.see();
      teams();
      for (const one of file.toJudge(now())) {
        const verdict = judge(one);
        if (verdict === 'wait') file.wait(one, now() + minute);
        else file.settle(one, verdict === 'nothing' ? [] : [...targets.goals().keys()], now());
        if (verdict === 'nothing') for (const { forget } of [ofSession, ofBox]) forget(one);
      }
      for (const one of file.toSend(now())) {
        const verdict = judge(one);
        if (verdict === 'nothing') {
          file.over(one);
          ofSession.forget(one);
          ofBox.dropped(one);
        } else if (verdict === 'wait') file.again(one, now() + minute);
        else sender.start(one, verdict);
      }
    },
    idle: sender.idle,
  };
};
