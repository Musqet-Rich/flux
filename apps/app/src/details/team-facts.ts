import type { SessionRow, TeamRole } from '@flux/protocol';
import { teamRole } from '@flux/protocol';

import type { TeamNow } from '../list/team-now.ts';
import { titleText } from '../list/title-text.ts';
import type { Fact } from './session-facts.ts';

type Row = Pick<SessionRow, 'session' | 'reportsTo'>;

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
  return { name, value: titleText(manager.title), go };
};

// What a session is in the team, and whom it reports to. That stays as it was opened
// (6-director, 5). Nothing while nobody knows who the Director is.
export const teamFacts = (
  row: Row,
  team: TeamNow,
  all: readonly SessionRow[],
  open: (session: string) => void,
): readonly Fact[] =>
  team.isKnown
    ? [
        { name: 'Role', value: words[teamRole.of(row, team.director?.session)] },
        reportsTo(row, team, all, open),
      ]
    : [];
