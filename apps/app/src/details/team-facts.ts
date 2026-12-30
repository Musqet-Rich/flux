import type { SessionRow, TeamRole } from '@flux/protocol';
import { teamRole } from '@flux/protocol';

import { openUnder } from '../list/open-under.ts';
import type { TeamNow } from '../list/team-now.ts';
import { teamNotes } from '../list/team-notes.ts';
import { titleText } from '../list/title-text.ts';
import type { Fact } from './session-facts.ts';

type Row = SessionRow;

const words: Partial<Record<TeamRole, string>> = {
  director: 'Director',
  lead: 'Lead',
  builder: 'Builder',
};

const reportsTo = (
  { reportsTo: whom }: Row,
  { director }: TeamNow,
  all: readonly SessionRow[],
  open: (session: string) => void,
): Fact => {
  const name = 'Reports to';
  if (typeof whom !== 'string') return { name, value: 'You' };
  const manager =
    whom === 'director'
      ? director
      : all.find((one) => one.session === whom && typeof one.deleted !== 'number');
  if (manager === undefined) {
    const none = 'Nobody until there is a Director';
    return { name, value: whom === 'director' ? none : 'A Lead that is not there any more' };
  }
  const go = (): void => {
    open(manager.session);
  };
  const title = titleText(manager.title);
  const isSettled = whom !== 'director' && !openUnder.isOpen(manager);
  return { name, value: isSettled ? `${title} (settled)` : title, go };
};

// Who settled it, or brought it back if that was not the operator. The place of one that has gone on since
// says nothing any more.
const putBy = (row: Row, all: readonly SessionRow[]): readonly Fact[] => {
  const by = teamNotes(all, true).putBy(row);
  const isSettled = row.place?.place === 'settled' && !openUnder.isOpen(row);
  const you = typeof row.reportsTo === 'string' ? 'You' : undefined;
  if (isSettled) return [{ name: 'Settled by', value: by ?? you }];
  return by !== undefined && row.place?.place === 'normal'
    ? [{ name: 'Brought back by', value: by }]
    : [];
};

const settledUnder = (row: Row, all: readonly SessionRow[]): Fact => ({
  name: 'Its team',
  value: teamNotes(all, true).settledUnder(row),
});

// What a session is in the team, and whom it reports to. That stays as it was opened
// (6-director, 5). Nothing while nobody knows who the Director is.
export const teamFacts = (
  row: Row,
  team: TeamNow,
  all: readonly SessionRow[],
  open: (session: string) => void,
): readonly Fact[] => [
  ...(team.isKnown
    ? [
        { name: 'Role', value: words[teamRole.of(row, team.director?.session)] },
        reportsTo(row, team, all, open),
        settledUnder(row, all),
      ]
    : []),
  ...putBy(row, all),
];
