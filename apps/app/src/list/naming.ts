import type { SessionRow } from '@flux/protocol';

import type { Connection } from '../connection/connection.ts';
import type { Watched } from '../connection/watched.ts';
import type { NoticeBoard } from '../page/notice-board.ts';
import type { Tried } from './ask-change.ts';
import { askChange } from './ask-change.ts';
import { titleText } from './title-text.ts';

// Why a name was not given.
export interface NotNamed {
  why: string;
  // `unsent`: no box was asked. `unknown`: one was, and its answer never came.
  how: 'refused' | 'unknown' | 'unsent';
}

export interface Naming {
  // Gives a session this name. `row`: as the operator saw it, so that a later name from elsewhere is not
  // lost unseen. `null` if it has the name now.
  rename: (row: SessionRow, title: string) => Promise<NotNamed | null>;
  // This session as it is now, kept up to date.
  rowNow: (row: SessionRow) => Watched<SessionRow>;
}

// What a box does that writes down who gave a name.
const feature = 'rename';

// What a session is called (4-session-life, 2.3). The box writes it down, and only then it shows.
export const naming = (
  connection: Pick<Connection, 'set' | 'now' | 'sessions'>,
  board: NoticeBoard,
  latest: (row: SessionRow) => SessionRow,
): Naming => {
  const ask = askChange.only(connection, feature);
  // A name does not wait for a box: whoever leaves it meanwhile would have it changed later.
  const whyNotAsked = (): string | undefined => {
    const line = connection.now();
    if (line.state !== 'ready') {
      return 'No box can be reached now. Try again when you are connected.';
    }
    if (line.features.includes(feature)) return undefined;
    return 'The box you are connected to now is an older one and cannot rename a session.';
  };
  // Said on the page as well, for somebody who has closed the window by then.
  const notNamed = (seen: SessionRow, came: Extract<Tried, { why: string }>): NotNamed => {
    if (came.code === 'no_answer') {
      const unknown = 'The connection broke, so it may or may not have the new name.';
      board.show({ text: unknown, isRefusal: true });
      return { why: unknown, how: 'unknown' };
    }
    const { title } = latest(seen);
    const isOther = title !== seen.title;
    const text = isOther ? `${came.why} It is called “${titleText(title)}” now.` : came.why;
    board.show({ text: `Not renamed. ${text}`, isRefusal: true });
    return { why: came.why, how: 'refused' };
  };
  return {
    rename: async (row, title) => {
      const why = whyNotAsked();
      if (why !== undefined) return { why, how: 'unsent' };
      const body = { name: 'title', value: title };
      const stamp = row.stamps?.title ?? null;
      const came = await ask({ kind: 'session.mark', session: row.session, body, stamp });
      if ('why' in came) return notNamed(row, came);
      board.show({ text: 'Renamed' });
      return null;
    },
    rowNow: (row) => ({ now: () => latest(row), watch: connection.sessions.watch }),
  };
};
