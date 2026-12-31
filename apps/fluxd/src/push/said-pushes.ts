import type { Notifications, PushNotice, SessionState } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { pushNote } from '../session/push-note.ts';
import { team } from '../team/team.ts';
import { isQuiet } from './is-quiet.ts';
import type { Noticed, PushFile } from './push-file.ts';
import { pushTitle } from './push-title.ts';
import { whoseItIs } from './whose-it-is.ts';

export interface SaidPushesOptions {
  // This box.
  self: string;
  store: LogStore;
  file: Pick<PushFile, 'reason' | 'notice'>;
  now: () => number;
}

export interface SaidPushes {
  // Notices what the agent of this session had to say to the phone.
  see: (session: string) => void;
  // What is to be sent of it, as `judgePush` says it.
  judge: (
    session: string,
    since: number,
    setting: Notifications,
  ) => 'nothing' | 'wait' | PushNotice;
  // Whether the agent told the phone in this turn what it wanted to be known, and the operator was not
  // there since. If they were, that is dealt with, and what comes after it is something else.
  toldIn: (session: string, turn: SessionState['turn']) => boolean;
}

const minute = 60_000;
// What is older when this box learns of it is no news any more (3-security, 3.8).
const news = 10 * minute;

const before = 'push:';
// Under which name the file keeps it. No session is called so.
const keyOf = (session: string): string => `${before}${session}`;

// Nothing if it is about something else.
const sessionOf = (key: string): string | undefined =>
  key.startsWith(before) ? key.slice(before.length) : undefined;

// The operator wrote to the session since, or had it on screen.
const wasThere = (log: LogStore, session: string, since: number): boolean => {
  if ((team.row(log, session)?.stamps?.seen ?? 0) >= since) return true;
  for (const { stamp, body } of log.newest('msg.user', session)) {
    if (stamp < since) return false;
    // It has the message when it is free. What was written before is no answer to what it said since.
    const written = log.command(body.id)?.stamp ?? stamp;
    if (body.from === 'operator' && written >= since) return true;
  }
  return false;
};

// What agents say to the phone by themselves (`flux_push`). The words are in the chat only.
const from = ({ self, store, file, now }: SaidPushesOptions): SaidPushes => ({
  see: (session) => {
    const said = pushNote.last(store, session, now() - news);
    if (!said) return;
    const one: Noticed = { session: keyOf(session), since: said.at };
    const reason = `${String(said.at)} ${said.turn}`;
    if (file.reason(one.session) !== reason) file.notice(one, now(), reason);
  },
  judge: (session, since, setting) => {
    const row = team.row(store, session);
    if (row?.owner !== self || !team.isThere(row)) return 'nothing';
    if (whoseItIs(store, row) !== 'operator' || setting['needs-you'] !== true) return 'nothing';
    if (isQuiet(setting, now())) return 'wait';
    const said = wasThere(store, session, since) ? undefined : pushNote.last(store, session, since);
    if (!said) return 'nothing';
    const tag = `${session}/push/${String(since)}`;
    return { title: pushTitle(row.title), text: said.words, tag, session };
  },
  toldIn: (session, turn) => {
    const [at, told] = file.reason(keyOf(session))?.split(' ') ?? [];
    return told !== undefined && told === turn?.id && !wasThere(store, session, Number(at));
  },
});

export const saidPushes = { from, sessionOf };
