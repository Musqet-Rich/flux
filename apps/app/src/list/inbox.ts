import type { SessionRow } from '@flux/protocol';
import { needsOperator } from '@flux/protocol';

import type { SessionsView } from '../connection/session-list.ts';
import { accountWorry } from '../page/account-worry.ts';
import { mayPlace } from './may-place.ts';
import type { GroupName } from './group-of.ts';
import { groupOf } from './group-of.ts';
import { placeKey } from './place-key.ts';
import { sinceOf } from './since-of.ts';
import type { RowNotes } from './row-line.ts';
import { rowLine } from './row-line.ts';
import type { Judge, Standing } from './standing.ts';
import { standing } from './standing.ts';
import { teamNotes } from './team-notes.ts';

export interface InboxItem {
  row: SessionRow;
  standing: Standing;
  // By the operator, with its menu.
  canPutAway: boolean;
  // Among those of its part.
  canMove: boolean;
  // It is in Needs you, and that is not for its manager to see to.
  needsYou: boolean;
  // Below those that ask something.
  isDone: boolean;
  // Where it is among those like it.
  key: number;
  // Those that report to it, each with its own.
  team: readonly InboxItem[];
  notes?: RowNotes | undefined;
  // Why its account cannot be used, for one that waits for it.
  account?: string | undefined;
}

export type Inbox = Readonly<Record<GroupName, readonly InboxItem[]>>;

export interface InboxOptions extends Judge {
  // Where the session that is open is shown, which can differ from where it belongs (`next-hold.ts`).
  hold?: { session: string; standing: Standing; since: number } | undefined;
  // Also those that are not in the list, for what is said of a team.
  everyone?: Pick<SessionsView, 'sessions' | 'state'>;
  // What the boxes have said of their accounts.
  values?: Parameters<typeof accountWorry>[0];
}

interface Placed {
  row: SessionRow;
  standing: Standing;
  // Where it is put, which differs for the one that is held.
  put: Standing;
  key: number;
  canPutAway: boolean;
  canMove: boolean;
  notes: RowNotes | undefined;
  account: string | undefined;
}

const rank = ({ put }: Placed): number => (put === 'finished' ? 1 : 0);

// Those that ask something before those that are done, then the newest first, or as the operator has
// put them. By when it came to stand so and not by the last thing in it, or the rows of sessions at
// work would keep changing places.
const inOrder = (a: Placed, b: Placed): number =>
  rank(a) - rank(b) || a.key - b.key || (a.row.session < b.row.session ? -1 : 1);

const isSettled = ({ put }: Placed): boolean => put === 'settled';

const item = (one: Placed, team: InboxItem[], hasManager = false): InboxItem => ({
  row: one.row,
  standing: one.standing,
  canPutAway: one.canPutAway,
  canMove: one.canMove,
  needsYou: one.standing === 'needs_you' && needsOperator(one.row, hasManager),
  isDone: rank(one) === 1,
  key: one.key,
  team,
  notes: one.notes,
  account: one.account,
});

// By their titles, so that a team that is unfolded stays as it is while they come to stand
// otherwise.
const byTitle = new Intl.Collator('en', { numeric: true });
const inTeam = ({ row: a }: Placed, { row: b }: Placed): number =>
  byTitle.compare(a.title, b.title) || (a.session < b.session ? -1 : 1);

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
  const withTeam = (one: Placed, hasManager = false): InboxItem => {
    shown.add(one.row.session);
    const team = (members.get(one.row.session) ?? [])
      .filter(({ row }) => !shown.has(row.session))
      .toSorted(inTeam);
    return item(
      one,
      team.map((member) => withTeam(member, true)),
      hasManager,
    );
  };
  const items = heads.map((head) => withTeam(head));
  // What is left reports to itself in a circle, which only a mistake can bring about.
  for (const one of placed) if (!shown.has(one.row.session)) items.push(withTeam(one));
  return items;
};

// The session list as it is shown: the groups, and in them each session with its team.
export const inbox = (sessions: readonly SessionRow[], options: InboxOptions): Inbox => {
  const { hold, director, everyone, values = [] } = options;
  const notes = everyone && teamNotes(everyone.sessions, everyone.state === 'ready');
  const placed = sessions
    .map((row): Placed => {
      const now = standing(row, options);
      const own = {
        row,
        standing: now,
        put: now,
        key: placeKey(row, sinceOf(row)),
        canPutAway: mayPlace.canPutAway(row, options),
        canMove: mayPlace.canMove(row, options),
        notes: notes && rowLine.notes(row, now, notes),
        account:
          now === 'waiting' ? accountWorry(values, row.owner, options.now)?.short : undefined,
      };
      return hold?.session === row.session
        ? { ...own, put: hold.standing, key: placeKey(row, hold.since) }
        : own;
    })
    .toSorted(inOrder);
  const puts = new Map(placed.map(({ row, put }) => [row.session, put]));
  // A settled one leaves its team, or the teams would only ever grow.
  const items = [
    ...teamsOf(
      placed.filter((one) => !isSettled(one)),
      director ?? undefined,
    ),
    ...placed.filter((one) => isSettled(one)).map((one) => item(one, [])),
  ];
  const of = (name: GroupName): InboxItem[] =>
    items.filter(({ row }) => groupOf(puts.get(row.session) ?? 'finished') === name);
  return {
    needs: of('needs'),
    working: of('working'),
    snoozed: of('snoozed'),
    settled: of('settled'),
  };
};
