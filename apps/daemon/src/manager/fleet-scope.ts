import type { SessionSummary } from '@flux/protocol';
import { resolve } from 'node:path';

import type { SessionRecord } from '../create-session-store.ts';
import { chainScope } from './chain-scope.ts';
import type { FleetFilter } from './fleet-filter.ts';
import type { ManagerControlOptions } from './manager-types.ts';

// Which sessions `flux_sessions_list` shows (ADR 0046 § 4). A scope is chosen and filters narrow
// within it; nothing widens it silently. The scope is the caller's children (the sessions it
// opened and its direct children in the tree), by default or with
// `children: true`, or with `all: true` the whole fleet; a `chain` manager's reach (ADR 0042 § 2,
// chain-scope.ts) bounds both. `repo` and `state` then narrow it. Archived sessions are out unless
// asked for: `all: true` with no `state` lists them, and a `state` naming `archived` matches them
// (and only them) in either scope. What the scope hid, the sessions `all: true` with the same
// filters would add, is counted, so nothing disappears silently.

// `hidden` and `hiddenArchived` split what the scope hid: live sessions not under the caller, and
// archived ones (the caller's own included).
export interface FleetScope {
  shown: SessionSummary[];
  hidden: number;
  hiddenArchived: number;
}

// Paths compared as the filesystem would, so a trailing slash or a `..` never splits a repository.
const sameRepo = (a: string, b: string): boolean => resolve(a) === resolve(b);

// The caller's children: the sessions it opened (`opener`, ADR 0042 § 9) and its direct children
// in the tree (`parent`, § 1), for every caller. An archive cascade or a move under a new manager
// re-parents a session without touching its opener, and the heir must still see it.
const childOf = (
  options: ManagerControlOptions,
  caller: SessionRecord,
  s: SessionSummary,
): boolean =>
  s.parent === caller.session || options.sessions.get(s.session).opener === caller.session;

// An archived row matches only `archived`, whatever its stored state; with no `state` it is
// listed only in the whole-fleet scope.
const stateMatches = (s: SessionSummary, filter: FleetFilter, all: boolean): boolean => {
  if (filter.state === undefined) return s.archived !== true || all;
  return filter.state.includes(s.archived === true ? 'archived' : s.state);
};

// The repositories a general may name in a refusal: those of the sessions its reach lists
// (#232); undefined for a caller whose list is the whole fleet.
const reachOf = (
  options: ManagerControlOptions,
  caller: SessionRecord,
): readonly string[] | undefined =>
  chainScope.readable(options.sessions, caller) === undefined
    ? undefined
    : chainScope.listed(options.sessions, caller).map((s) => s.repo);

const filterOf = async (
  options: ManagerControlOptions,
  caller: SessionRecord,
  filter: FleetFilter,
): Promise<(s: SessionSummary, all: boolean) => boolean> => {
  // An unknown or ambiguous name is refused with the candidates, as the open refuses it, but a
  // general's refusal names only the repositories within its reach.
  const repo =
    filter.repo === undefined
      ? undefined
      : await (options.resolveRepo?.(filter.repo, reachOf(options, caller)) ?? filter.repo);
  return (s, all) => (repo === undefined || sameRepo(s.repo, repo)) && stateMatches(s, filter, all);
};

export const fleetScope = async (
  options: ManagerControlOptions,
  caller: SessionRecord,
  filter: FleetFilter,
): Promise<FleetScope> => {
  const matches = await filterOf(options, caller, filter);
  const fleet = chainScope.listed(options.sessions, caller).filter((s) => matches(s, true));
  if (filter.all === true) return { shown: fleet, hidden: 0, hiddenArchived: 0 };
  const shown = fleet.filter((s) => matches(s, false) && childOf(options, caller, s));
  const kept = new Set(shown);
  const archived = fleet.filter((s) => s.archived === true && !kept.has(s)).length;
  return { shown, hidden: fleet.length - shown.length - archived, hiddenArchived: archived };
};
