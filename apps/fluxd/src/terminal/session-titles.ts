import type { LogStore } from '../log/log-store.ts';
import { quotedTitle } from '../session/quoted-title.ts';
import { team } from '../team/team.ts';

const most = 10;

// A line for each of these sessions, the first few by their titles.
export const sessionTitles = (sessions: readonly string[], store: LogStore): string[] => [
  ...sessions.slice(0, most).map((one) => quotedTitle(team.row(store, one)?.title, '') || one),
  ...(sessions.length > most ? [`and ${sessions.length - most} more`] : []),
];
