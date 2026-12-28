import type { SessionRow } from '@flux/protocol';

import type { Judge, Standing } from './standing.ts';
import { standing } from './standing.ts';

export interface InboxItem {
  row: SessionRow;
  standing: Standing;
  // Those that report to it, each with its own.
  team: readonly InboxItem[];
}

export type GroupName = 'needs' | 'working' | 'snoozed' | 'settled';
export type Inbox = Readonly<Record<GroupName, readonly InboxItem[]>>;

export interface InboxOptions extends Judge {
  // The session that is open keeps the place it had when it was opened, so that it does not jump
  // away under the finger.
  hold?: { session: string; standing: Standing } | undefined;
}

interface Placed {
  row: SessionRow;
  standing: Standing;
  // Where it is put, which differs for the one that is held.
  put: Standing;
}

const groups: Readonly<Record<Standing, GroupName>> = {
  needs_you: 'needs',
  finished: 'needs',
  starting: 'working',
  working: 'working',
  waiting: 'working',
  moving: 'working',
  snoozed: 'snoozed',
  settled: 'settled',
};

const rank = ({ put }: Placed): number => (put === 'finished' ? 1 : 0);
const since = ({ row }: Placed): number => row.state?.since ?? row.active;

// Those that ask something before those that are done, then as the operator has put them, then the
// newest first. By when it came to stand so and not by the last thing in it, or the rows of
// sessions at work would keep changing places.
const inOrder = (a: Placed, b: Placed): number => {
  const byHand = (a.row.order ?? Infinity) - (b.row.order ?? Infinity);
  return (
    rank(a) - rank(b) ||
    (Number.isNaN(byHand) ? 0 : byHand) ||
    since(b) - since(a) ||
    (a.row.session < b.row.session ? -1 : 1)
  );
};

const isSettled = ({ put }: Placed): boolean => put === 'settled';

const alone = ({ row, standing: now }: Placed): InboxItem => ({ row, standing: now, team: [] });

const teamsOf = (placed: readonly Placed[], director: string | undefined): InboxItem[] => {
  const known = new Set(placed.map(({ row }) => row.session));
  const members = new Map<string, Placed[]>();
  const heads: Placed[] = [];
  for (const one of placed) {
    const { reportsTo } = one.row;
    const boss = reportsTo === 'director' ? director : reportsTo;
    // Whose manager is not in the list stands by itself, so that nobody is lost.
    if (typeof boss !== 'string' || !known.has(boss)) heads.push(one);
    else members.set(boss, [...(members.get(boss) ?? []), one]);
  }
  const shown = new Set<string>();
  const withTeam = (one: Placed): InboxItem => {
    shown.add(one.row.session);
    const team = (members.get(one.row.session) ?? []).filter(({ row }) => !shown.has(row.session));
    return { row: one.row, standing: one.standing, team: team.map((member) => withTeam(member)) };
  };
  const items = heads.map((head) => withTeam(head));
  // What is left reports to itself in a circle, which only a mistake can bring about.
  for (const one of placed) if (!shown.has(one.row.session)) items.push(withTeam(one));
  return items;
};

// The session list as it is shown: the groups, and in them each session with its team.
export const inbox = (sessions: readonly SessionRow[], options: InboxOptions): Inbox => {
  const { hold, director } = options;
  const placed = sessions
    .filter(({ deleted }) => typeof deleted !== 'number')
    .map((row): Placed => {
      const now = standing(row, options);
      return { row, standing: now, put: hold?.session === row.session ? hold.standing : now };
    })
    .toSorted(inOrder);
  const puts = new Map(placed.map(({ row, put }) => [row.session, put]));
  // A settled one leaves its team, or the teams would only ever grow.
  const items = [
    ...teamsOf(
      placed.filter((one) => !isSettled(one)),
      director,
    ),
    ...placed.filter((one) => isSettled(one)).map((one) => alone(one)),
  ];
  const of = (name: GroupName): InboxItem[] =>
    items.filter(({ row }) => groups[puts.get(row.session) ?? 'finished'] === name);
  return {
    needs: of('needs'),
    working: of('working'),
    snoozed: of('snoozed'),
    settled: of('settled'),
  };
};
