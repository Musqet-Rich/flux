import type { SessionRow } from '@flux/protocol';

import { team } from '../team/team.ts';
import { whoSettled } from '../team/who-settled.ts';
import { whoStopped } from '../team/who-stopped.ts';
import type { ToolPlace } from './flux-tool.ts';
import { quotedName } from './quoted-name.ts';
import { quotedTitle } from './quoted-title.ts';

export interface SendTargets {
  readonly rows: readonly SessionRow[];
  // A line for each that gets nothing, and what else is to be said.
  readonly words: readonly string[];
}

const everyone = 'all';
// More than any team has.
const most = 100;

// It may be a whole text that was put into the wrong field.
const longest = 80;
const shortOf = (id: string): string => (id.length > longest ? `${id.slice(0, longest)}…` : id);
const shown = (id: string): string => quotedName(shortOf(id));

const badTo =
  'Say in "to" who gets it: the id of a session, a list of ids, or "all" for every open session that reports to you.';

const idsIn = (to: unknown): readonly string[] | undefined => {
  const list: readonly unknown[] = Array.isArray(to) ? to : [to];
  const named = list.filter((one): one is string => typeof one === 'string' && one.trim() !== '');
  return named.length === 0 || named.length < list.length || named.length > most
    ? undefined
    : named.map((one) => one.trim());
};

const nameOf = (row: SessionRow): string =>
  `${quotedTitle(row.title, '') || 'One without a title'}, id ${row.session}`;

// Why a session of the team gets no order, in words that say what to do.
const whyNot = ({ agents }: ToolPlace, row: SessionRow): string | undefined => {
  if (!team.isThere(row)) return 'It was deleted. Open another one for the work.';
  if (whoSettled(row) === 'operator') {
    return 'The operator settled it, so leave it unless they ask. If they did, bring it back with flux_update and "open".';
  }
  if (!team.isOpen(row)) {
    return 'It is settled. Bring it back with flux_update and "open", or open another one for the work.';
  }
  return agents.includes(row.agent)
    ? undefined
    : 'This box has no agent of its kind now. Tell the operator.';
};

// Whether the operator stopped it, and nobody has had it go on since.
const isStopped = ({ store }: ToolPlace, session: string): boolean => {
  const last = whoStopped(store, session);
  return last?.did === 'stopped' && last.by === 'operator';
};

// Those that "all" is, but for the ones that the operator stopped. To start one of these again somebody has
// to mean that one.
const everybody = (
  place: ToolPlace,
  reportsTo: string,
  named: readonly string[],
  starts: boolean,
): { readonly ids: readonly string[]; readonly words: readonly string[] } => {
  const open = team.openUnder(place.store, reportsTo);
  if (open.length === 0) {
    return { ids: [], words: ['No open session reports to you, so "all" is nobody.'] };
  }
  const left = open.filter(
    ({ session }) => starts && !named.includes(session) && isStopped(place, session),
  );
  return {
    ids: open.filter((row) => !left.includes(row)).map(({ session }) => session),
    words: left.map(
      (row) =>
        `${nameOf(row)}: not sent. The operator stopped it. If the operator asked for it to go on, name it by its id.`,
    ),
  };
};

// Whom an order goes to. `starts`: it has a session begin a turn. A text says what is wrong with all of
// it. For one that is not there it says the same as for one of another team, as a session is told nothing
// about those.
const read = (
  place: ToolPlace,
  manager: SessionRow,
  to: unknown,
  starts = true,
): SendTargets | string => {
  const { store } = place;
  const asked = idsIn(to);
  if (!asked) return badTo;
  const isDirector = team.roleOf(store, manager) === 'director';
  const named = asked.filter((one) => one !== everyone);
  const all = asked.includes(everyone)
    ? everybody(place, isDirector ? 'director' : manager.session, named, starts)
    : { ids: [], words: [] };
  const ids = new Set([...all.ids, ...named]);
  const words = [
    ...all.words,
    ...(ids.delete(manager.session) ? ['Your own id was left out.'] : []),
    ...(new Set(named).size < named.length
      ? ['An id that was there more than once counts once.']
      : []),
  ];
  const rows: SessionRow[] = [];
  for (const id of ids) {
    const row = team.row(store, id);
    if (!row || !team.leads(store, manager, row)) {
      words.push(`${shown(id)}: not sent. No session of your team has that id.`);
      continue;
    }
    const why = whyNot(place, row);
    if (why === undefined) rows.push(row);
    else words.push(`${nameOf(row)}: not sent. ${why}`);
  }
  return { rows, words };
};

export const sendTargets = { read, nameOf, shown, isStopped };
