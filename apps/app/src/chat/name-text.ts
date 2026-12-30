import type { SessionRow, TeamRole } from '@flux/protocol';
import { teamRole } from '@flux/protocol';

import { titleText } from '../list/title-text.ts';
import type { Doer } from './chat-item.ts';

export interface Name {
  // Missing if it is not here, as one that was deleted, and then it cannot be opened.
  title: string | undefined;
  // Missing if that is not known.
  role: TeamRole | undefined;
}

export type Names = (session: string) => Name;

const nobody: Name = { title: undefined, role: undefined };

// What the sessions that a chat speaks of are called now. `director`: missing if nobody has said.
const of = (
  sessions: ReadonlySet<string>,
  rows: readonly SessionRow[],
  director: string | null | undefined,
): ReadonlyMap<string, Name> => {
  const names = new Map(
    rows
      .filter(({ session, deleted }) => sessions.has(session) && typeof deleted !== 'number')
      .map((row): [string, Name] => {
        const role = teamRole.of(row, director);
        const isKnown = role !== 'ordinary' || director !== undefined;
        return [row.session, { title: titleText(row.title), role: isKnown ? role : undefined }];
      }),
  );
  if (typeof director === 'string' && sessions.has(director) && !names.has(director)) {
    names.set(director, { title: undefined, role: 'director' });
  }
  return names;
};

const roles: Readonly<Record<TeamRole, string>> = {
  director: 'the Director',
  lead: 'the Lead',
  builder: 'the Builder',
  // Whoever gave an order led somebody then.
  ordinary: 'a former Director,',
};

// Of one that did something to a session that it led: who that is, up to its title. Never an id.
const roleText = ({ title, role }: Name): string => {
  if (title === undefined) return role === 'director' ? 'the Director' : 'another session';
  return role === undefined ? 'the session' : roles[role];
};

const text = (doer: Doer, names: Names): string => {
  if (doer === 'operator') return 'you';
  const name = names(doer.session);
  return [roleText(name), ...(name.title === undefined ? [] : [`“${name.title}”`])].join(' ');
};

export const nameText = { nobody, of, roleText, text };
