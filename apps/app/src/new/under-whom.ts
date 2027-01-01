import type { CommandArgs } from '@flux/protocol';
import { teamRole } from '@flux/protocol';

import type { TeamNow } from '../list/team-now.ts';
import { titleText } from '../list/title-text.ts';
import { modelText } from '../model/model-text.ts';

// Whom a new session is to report to: the word `director`, a Lead, `null` for nobody, or this if it
// is to be the Director itself.
const asDirector = 'as-director';

// What its box is asked for by that. With the stamp of who is the Director now, as no later choice is to
// be undone.
export type Under = Pick<CommandArgs['session.open'], 'reportsTo' | 'asDirector'> | undefined;

// What it is to be: which kind of agent, on a box that can open the Director or cannot.
export interface Kind {
  agent: string;
  canDirect: boolean;
}

export interface UnderOption {
  value: string | null;
  name: string;
  isOff?: boolean;
}

export interface UnderView {
  options: readonly UnderOption[];
  // The one that counts now.
  value: string | null;
  // The same in a few words, if it is somebody.
  short: string | undefined;
  under: Under;
  // What was chosen and is not possible any more, or what the choice does to others.
  note: string | undefined;
}

const optionsFor = (team: TeamNow, { agent, canDirect }: Kind): readonly UnderOption[] => {
  const { director, leads, limit } = team;
  // One that has as many as it may is shown with the number, and cannot be chosen.
  const option = (value: string, name: string, open: number): UnderOption =>
    limit !== null && open >= limit
      ? { value, name: `${name} (${String(open)} of ${String(limit)})`, isOff: true }
      : { value, name };
  return [
    { value: null, name: 'Nobody' },
    ...(team.isKnown && canDirect && teamRole.mayHold(agent, 'director')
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
  { agent, canDirect, full }: Kind & { full: UnderOption | undefined },
): string => {
  const end = 'so it reports to nobody.';
  if (full) return `No more can be opened under ${full.name}, ${end}`;
  if (!isKnown) return `Nobody knows yet who the Director is, ${end}`;
  if (wanted === asDirector && teamRole.mayHold(agent, 'director') && !canDirect)
    return `This box cannot open the Director, ${end}`;
  const role = wanted === asDirector || wanted === 'director' ? roles[wanted] : 'a Builder';
  const isThere =
    wanted === asDirector ||
    (wanted === 'director' ? director !== undefined : leads.some((l) => l.row.session === wanted));
  return isThere
    ? `${modelText.agentName(agent)} cannot be ${role} yet, ${end}`
    : `The ${wanted === 'director' ? 'Director' : 'Lead'} that was chosen is not there any more, ${end}`;
};

const view = (team: TeamNow, kind: Kind, wanted: string | null): UnderView => {
  const options = optionsFor(team, kind);
  const found = options.find(({ value }) => value === wanted);
  if (wanted !== null && (found === undefined || found.isOff === true)) {
    const note = lostText(team, wanted, { ...kind, full: found });
    return { options, value: null, short: undefined, under: undefined, note };
  }
  const none = { short: undefined, under: undefined, note: undefined };
  if (wanted === null) return { options, value: null, ...none };
  if (wanted !== asDirector) {
    const lead = team.leads.find(({ row }) => row.session === wanted);
    const short = `Under ${lead ? titleText(lead.row.title) : 'the Director'}`;
    return { options, value: wanted, short, under: { reportsTo: wanted }, note: undefined };
  }
  const { director, stamp } = team;
  return {
    options,
    value: wanted,
    short: 'As the Director',
    under: { asDirector: { stamp } },
    note:
      director &&
      `“${titleText(director.title)}” becomes an ordinary session, and the Leads report to the new one.`,
  };
};

export const underWhom = { asDirector, view } as const;
