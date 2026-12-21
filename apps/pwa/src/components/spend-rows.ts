import type {
  SessionAccount,
  SessionSpend,
  Spend,
  SpendAccount,
  SpendGroup,
  SpendWindow,
  TokenUsage,
} from '@flux/protocol';
import { spendMethods } from '@flux/protocol';

import { formatRenewal } from './format-renewal.ts';

// What the Spend page (ADR 0063 § 11) shows, worked out from a `spend.read` answer so the
// components only lay it out. Display only: nothing here feeds back into a session.

// A share as a whole percentage: `utilisation`, a projection and a stop line are fractions.
const percent = (fraction: number): string => `${Math.round(fraction * 100)}%`;

export interface WindowView {
  percent: string;
  // The bar's fill, held to 0..100 so an odd reading never overflows it.
  fill: number;
  renew: string;
  // Its reset has passed, so it reads the window before: dimmed, with no projection.
  stale: boolean;
  projected: string | null;
  // The projection runs past the whole window before the reset.
  over: boolean;
}

const windowView = (w: SpendWindow | undefined, now: number): WindowView | null => {
  if (w === undefined) return null;
  const stale = Date.parse(w.resetsAt) <= now;
  const projected = stale || w.projected === undefined ? null : w.projected;
  return {
    percent: percent(w.utilisation),
    fill: Math.min(100, Math.max(0, w.utilisation * 100)),
    renew: stale ? '' : formatRenewal(w.resetsAt, now),
    stale,
    projected: projected === null ? null : percent(projected),
    over: projected !== null && projected > 1,
  };
};

// The login by its email (and organisation), an API key as such; a session keeping its own
// readings by its title, since it has no account to name.
const accountName = (account: SessionAccount | undefined): string => {
  if (account?.kind === 'api_key') return 'API key';
  if (account?.email === undefined) return 'Claude account';
  return account.org === undefined ? account.email : `${account.email} (${account.org})`;
};

export interface AccountView {
  key: string;
  label: string;
  // A session's own readings rather than a named account's.
  own: boolean;
  week: WindowView | null;
  fiveHour: WindowView | null;
  // The stop line as a percentage of the weekly bar, or null for none (no marker).
  stopLine: number | null;
  // The weekly use has reached the stop line: the row says so, and that is all it does.
  pastStop: boolean;
}

const accountView = (
  a: SpendAccount,
  titleOf: (session: string) => string,
  now: number,
): AccountView => {
  const weekly = a.windows.find((w) => w.name === 'seven_day');
  const week = windowView(weekly, now);
  const stopLine = a.stopLine === undefined ? null : a.stopLine * 100;
  return {
    key: a.key,
    label: a.session === undefined ? accountName(a.account) : titleOf(a.session),
    own: a.session !== undefined,
    week,
    fiveHour: windowView(
      a.windows.find((w) => w.name === 'five_hour'),
      now,
    ),
    stopLine,
    pastStop:
      a.stopLine !== undefined &&
      weekly !== undefined &&
      week?.stale !== true &&
      weekly.utilisation >= a.stopLine,
  };
};

// A token count in three significant figures or so: 940, 12k, 3.4M.
const tokens = (n: number): string => {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${n < 10_000 ? (n / 1000).toFixed(1) : Math.round(n / 1000)}k`;
  return `${n < 10_000_000 ? (n / 1_000_000).toFixed(1) : Math.round(n / 1_000_000)}M`;
};

// The week's four counts, cache reads (which usually lead) apart from the rest.
const breakdown = (u: TokenUsage): string =>
  `in ${tokens(u.input)} · out ${tokens(u.output)} · cache read ${tokens(u.cacheRead)} · write ${tokens(u.cacheWrite)}`;

export interface SessionView {
  session: string;
  title: string;
  today: string;
  week: string;
  breakdown: string;
  archived: boolean;
  deleted: boolean;
}

const sessionView = (s: SessionSpend): SessionView => ({
  session: s.session,
  title: s.title,
  today: tokens(spendMethods.total(s.today)),
  week: tokens(spendMethods.total(s.week)),
  breakdown: breakdown(s.week),
  archived: s.archived === true,
  deleted: s.deleted === true,
});

const weekOf = (s: SessionSpend): number => spendMethods.total(s.week);
const byWeek = (list: SessionSpend[]): SessionSpend[] =>
  list.toSorted((a, b) => weekOf(b) - weekOf(a));
const groupWeek = (g: SpendGroup): number =>
  weekOf(g.head) + g.sessions.reduce((sum, s) => sum + weekOf(s), 0);
const groupToday = (g: SpendGroup): number =>
  spendMethods.total(g.head.today) +
  g.sessions.reduce((sum, s) => sum + spendMethods.total(s.today), 0);

export interface GroupView {
  // The head's session id: the Director's or a Lead's.
  id: string;
  role: 'director' | 'lead';
  head: SessionView;
  // The group's totals, head and sessions together.
  today: string;
  week: string;
  sessions: SessionView[];
}

const groupView = (g: SpendGroup, role: GroupView['role']): GroupView => ({
  id: g.head.session,
  role,
  head: sessionView(g.head),
  today: tokens(groupToday(g)),
  week: tokens(groupWeek(g)),
  sessions: byWeek(g.sessions).map((s) => sessionView(s)),
});

export interface SpendView {
  accounts: AccountView[];
  // The Director's group first, if any, then the Leads' biggest first.
  groups: GroupView[];
  unmanaged: SessionView[];
}

// The daemon sends every list biggest first by the week's tokens; the page sorts again (a stable
// sort, so ties keep the daemon's order) rather than trust that a reading never arrives otherwise.
const spendView = (spend: Spend, titleOf: (session: string) => string, now: number): SpendView => ({
  accounts: spend.accounts.map((a) => accountView(a, titleOf, now)),
  groups: [
    ...(spend.director === undefined ? [] : [groupView(spend.director, 'director')]),
    ...spend.leads.toSorted((a, b) => groupWeek(b) - groupWeek(a)).map((g) => groupView(g, 'lead')),
  ],
  unmanaged: byWeek(spend.unmanaged).map((s) => sessionView(s)),
});

// The stop-line field's text as a fraction for `spend.setStopLine`: blank clears it (null), a
// percentage above 0 and up to 100 sets it, anything else is refused (undefined).
const parseStopLine = (text: string): number | null | undefined => {
  const trimmed = text.trim().replace(/%$/u, '').trim();
  if (trimmed === '') return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n <= 0 || n > 100) return undefined;
  return n / 100;
};

// A stop line back as the field shows it: a percentage to one decimal place at most.
const stopLineText = (stopLine: number | null): string =>
  stopLine === null ? '' : String(Math.round(stopLine * 10) / 10);

export const spendRows: {
  spendView: typeof spendView;
  tokens: typeof tokens;
  parseStopLine: typeof parseStopLine;
  stopLineText: typeof stopLineText;
} = { spendView, tokens, parseStopLine, stopLineText };
