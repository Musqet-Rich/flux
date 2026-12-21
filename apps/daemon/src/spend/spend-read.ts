import type {
  SessionSpend,
  SessionSummary,
  Spend,
  SpendAccount,
  SpendGroup,
  SpendWindow,
} from '@flux/protocol';
import { spendMethods } from '@flux/protocol';

import type { SessionTokens, StoredAccount, StoredWindow } from './create-spend-store.ts';

// `spend.read`'s answer (ADR 0063 § 11), assembled from what the spend store read: the account
// rows with each window's projection, and the sessions' tokens grouped by tier. Pure, so the
// sums, the grouping and the order are tested without a clock or a database.

// The local midnights the counts start at: today's, and six days before it, so `week` is the seven
// calendar days ending today in the box's time zone. Local setters keep 00:00 across a DST change.
const since = (now: Date): Spend['since'] => {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const week = new Date(today);
  week.setDate(week.getDate() - 6);
  return { today: today.toISOString(), week: week.toISOString() };
};

// The reading at the reset if use goes on at the rate between the window's first reading and its
// newest. None from one reading, after the reset, or from a falling rate.
const projected = (w: StoredWindow, now: Date): number | undefined => {
  if (w.readAt === undefined || w.firstAt === undefined || w.firstUtilisation === undefined) {
    return undefined;
  }
  const read = Date.parse(w.readAt);
  const first = Date.parse(w.firstAt);
  const reset = Date.parse(w.resetsAt);
  if (!(read > first) || !(reset > now.getTime())) return undefined;
  const rate = (w.utilisation - w.firstUtilisation) / (read - first);
  return rate >= 0 ? w.utilisation + rate * (reset - read) : undefined;
};

const windowRow = (w: StoredWindow, now: Date): SpendWindow => {
  const projection = projected(w, now);
  return {
    name: w.name,
    utilisation: w.utilisation,
    resetsAt: w.resetsAt,
    ...(w.readAt === undefined ? {} : { readAt: w.readAt }),
    ...(projection === undefined ? {} : { projected: projection }),
  };
};

const accountRow = (a: StoredAccount, now: Date): SpendAccount => ({
  key: a.key,
  ...(a.account === undefined ? {} : { account: a.account }),
  ...(a.session === undefined ? {} : { session: a.session }),
  windows: a.windows.map((w) => windowRow(w, now)),
  ...(a.stopLine === undefined ? {} : { stopLine: a.stopLine }),
});

const zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

const row = (s: SessionSummary, tokens: SessionTokens | undefined): SessionSpend => ({
  session: s.session,
  title: s.title,
  ...(s.tier === undefined ? {} : { tier: s.tier }),
  ...(s.archived === true ? { archived: true } : {}),
  ...(s.deleted === true ? { deleted: true } : {}),
  today: tokens?.today ?? { ...zero },
  week: tokens?.week ?? { ...zero },
});

const weekOf = (s: SessionSpend): number => spendMethods.total(s.week);
const groupWeek = (g: SpendGroup): number =>
  weekOf(g.head) + g.sessions.reduce((sum, s) => sum + weekOf(s), 0);

const biggest =
  <T>(size: (x: T) => number, name: (x: T) => string) =>
  (a: T, b: T): number =>
    size(b) - size(a) || name(a).localeCompare(name(b));
const bySession = biggest(weekOf, (s) => s.session);
const byGroup = biggest(groupWeek, (g) => g.head.session);

const isHead = (s: SessionSummary | undefined): boolean =>
  s?.tier === 'director' || s?.tier === 'lead';

export interface SpendInputs {
  accounts: StoredAccount[];
  tokens: Map<string, SessionTokens>;
  sessions: SessionSummary[];
  now: Date;
}

// A Lead or the Director heads its own group; a session goes under its parent when that heads one,
// and to Unmanaged otherwise. A session is listed while live or with tokens this week, and a head
// whenever its group lists anyone. The tree has one live Director (tree/one-root.ts); any other
// session of that tier, an archived one, is listed as a group with the Leads.
const assemble = (inputs: SpendInputs): Omit<Spend, 'since'> => {
  const byId = new Map(inputs.sessions.map((s) => [s.session, s]));
  const listed = (s: SessionSummary): boolean =>
    s.archived !== true || weekOf(row(s, inputs.tokens.get(s.session))) > 0;
  const members = new Map<string, SessionSpend[]>();
  const unmanaged: SessionSpend[] = [];
  for (const s of inputs.sessions) {
    if (isHead(s) || !listed(s)) continue;
    const spend = row(s, inputs.tokens.get(s.session));
    const parent = s.parent === undefined ? undefined : byId.get(s.parent);
    if (parent === undefined || !isHead(parent)) unmanaged.push(spend);
    else members.set(parent.session, [...(members.get(parent.session) ?? []), spend]);
  }
  const groups = inputs.sessions
    .filter((s) => isHead(s) && (listed(s) || members.has(s.session)))
    .map((s) => ({
      head: row(s, inputs.tokens.get(s.session)),
      sessions: (members.get(s.session) ?? []).toSorted(bySession),
    }));
  // An archived Director keeps its tier, so a live one is preferred for the slot.
  const directors = groups.filter((g) => g.head.tier === 'director');
  const director = directors.find((g) => g.head.archived !== true) ?? directors[0];
  return {
    accounts: inputs.accounts.map((a) => accountRow(a, inputs.now)),
    ...(director === undefined ? {} : { director }),
    leads: groups.filter((g) => g !== director).toSorted(byGroup),
    unmanaged: unmanaged.toSorted(bySession),
  };
};

export const spendRead: { since: typeof since; assemble: typeof assemble } = { since, assemble };
