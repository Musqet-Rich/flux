import { teamRole } from '@flux/protocol';

import type { TeamNow } from '../list/team-now.ts';
import { titleText } from '../list/title-text.ts';
import { modelText } from '../model/model-text.ts';

// Whom a new session is to report to: the word `director`, a Lead, `null` for nobody, or this if it
// is to be the Director itself.
const asDirector = 'as-director';

// What becomes of the choice. `seen`: the stamp of who was the Director then.
export type Under = { reportsTo: string } | { asDirector: true; seen: number | null } | undefined;

export interface UnderOption {
  value: string | null;
  name: string;
  isOff?: boolean;
}

export interface UnderView {
  options: readonly UnderOption[];
  // The one that counts now.
  value: string | null;
  under: Under;
  // What was chosen and is not possible any more, or what the choice does to others.
  note: string | undefined;
}

const optionsFor = (team: TeamNow, agent: string): readonly UnderOption[] => {
  const { director, leads, limit } = team;
  // One that has as many as it may is shown with the number, and cannot be chosen.
  const option = (value: string, name: string, open: number): UnderOption =>
    limit !== null && open >= limit
      ? { value, name: `${name} (${String(open)} of ${String(limit)})`, isOff: true }
      : { value, name };
  return [
    { value: null, name: 'Nobody' },
    ...(team.isKnown && teamRole.mayHold(agent, 'director')
      ? [{ value: asDirector, name: 'Nobody, as the Director' }]
      : []),
    ...(director && teamRole.mayHold(agent, 'lead')
      ? [option('director', 'Director', leads.length)]
      : []),
    ...(teamRole.mayHold(agent, 'builder')
      ? leads.map(({ row, open }) => option(row.session, `Lead: ${titleText(row.title)}`, open))
      : []),
  ];
};

const roles = { [asDirector]: 'the Director', director: 'a Lead' };

const lostText = (
  { isKnown, director, leads }: TeamNow,
  wanted: string,
  { agent, full }: { agent: string; full: UnderOption | undefined },
): string => {
  const end = 'so it reports to nobody.';
  if (full) return `No more can be opened under ${full.name}, ${end}`;
  if (!isKnown) return `Nobody knows yet who the Director is, ${end}`;
  const role = wanted === asDirector || wanted === 'director' ? roles[wanted] : 'a Builder';
  const isThere =
    wanted === asDirector ||
    (wanted === 'director' ? director !== undefined : leads.some((l) => l.row.session === wanted));
  return isThere
    ? `${modelText.agentName(agent)} cannot be ${role} yet, ${end}`
    : `The ${wanted === 'director' ? 'Director' : 'Lead'} that was chosen is not there any more, ${end}`;
};

const view = (team: TeamNow, agent: string, wanted: string | null): UnderView => {
  const options = optionsFor(team, agent);
  const found = options.find(({ value }) => value === wanted);
  if (wanted !== null && (found === undefined || found.isOff === true)) {
    const note = lostText(team, wanted, { agent, full: found });
    return { options, value: null, under: undefined, note };
  }
  if (wanted === null) return { options, value: null, under: undefined, note: undefined };
  if (wanted !== asDirector) {
    return { options, value: wanted, under: { reportsTo: wanted }, note: undefined };
  }
  const { director, stamp: seen } = team;
  return {
    options,
    value: wanted,
    under: { asDirector: true, seen },
    note:
      director &&
      `“${titleText(director.title)}” becomes an ordinary session, and the Leads report to the new one.`,
  };
};

export const underWhom = { asDirector, view } as const;
