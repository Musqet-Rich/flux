import type { QueueItem, SessionRow } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { directorsBefore } from './directors-before.ts';
import { handoverNews } from './handover-news.ts';
import { namesWith } from './names-with.ts';
import { readTeam } from './read-team.ts';
import { reportsUnder } from './reports-under.ts';
import { reportsWaiting } from './reports-waiting.ts';
import { team } from './team.ts';

export interface HandoverTeam {
  readonly text: string;
  // What the item is to name.
  readonly reports: NonNullable<QueueItem['reports']>;
}

export interface Asked {
  readonly log: LogStore;
  readonly box: string;
  readonly now: number;
  readonly manager: SessionRow;
  // In characters.
  readonly room: number;
  // Nothing else in the same message brings reports. If something does, the new ones are its to bring.
  readonly isAlone: boolean;
  // The ids of those that the same message brings by its wake or order.
  readonly brought: readonly string[];
}

const waitWords = (count: number): string[] => {
  if (count === 0) return [];
  const many = count === 1 ? '1 more waits' : `${String(count)} more wait`;
  return [`${many} for you, and come without your asking unless they are read before.`];
};

// The team of a manager that begins anew, with its new reports and the last one of each other session.
export const handoverTeam = ({ room, isAlone, brought, ...asked }: Asked): HandoverTeam => {
  const { log, manager } = asked;
  const { session } = manager;
  const waiting = {
    notGiven: log.reportsNotGiven(session, reportsUnder(log, session)),
    fresh: reportsWaiting(log, session),
  };
  const isDirector = team.roleNow(log, session) === 'director';
  const former = isDirector ? directorsBefore(log, session).sessions : [];
  const { notGiven, fresh, onTheirWay, toShow } = handoverNews(log, waiting, former, isAlone);
  const elsewhere = new Set([...fresh, ...brought]);
  const reader = { ...asked, news: toShow, counts: true, elsewhere };
  const { text, shown } = readTeam(reader, {
    room,
    counted: (_reader, _all, count) =>
      [
        `Reports here that are new to you: ${String(count)}.`,
        ...waitWords(fresh.size + onTheirWay.size - count),
      ].join(' '),
  });
  const isShown = new Set(shown);
  const known = {
    isNew: (id: string) => fresh.has(id) || onTheirWay.has(id),
    isShown: (id: string) => isShown.has(id),
  };
  return { text, reports: [...notGiven.values()].flatMap((all) => namesWith(all, known)) };
};
