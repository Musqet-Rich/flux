import type { SessionSummary } from '@flux/protocol';
import { resolve } from 'node:path';

import type { SessionRecord } from '../create-session-store.ts';
import { managerAsks } from '../manager-asks.ts';
import { chainScope } from './chain-scope.ts';
import type { FleetFilter } from './fleet-filter.ts';
import { fleetFilter } from './fleet-filter.ts';
import type { ManagerControlOptions } from './manager-types.ts';

// Which sessions `flux_sessions_list` shows (ADR 0046 § 4). A `chain` manager's reach (ADR 0042
// § 2, chain-scope.ts) bounds everything, and archived sessions stay out. The filters combine
// with AND. With none given, the default scope applies: the caller's children, the sessions in
// its own repository and any session with an open ask, the ones a manager is responsible for or
// works beside, since a list of a hundred rows gets skimmed. `all: true` lifts only that default.
// `hidden` counts what the default left out, so nothing disappears silently.

export interface FleetScope {
  shown: SessionSummary[];
  hidden: number;
}

// Paths compared as the filesystem would, so a trailing slash or a `..` never splits a repository.
const sameRepo = (a: string, b: string): boolean => resolve(a) === resolve(b);

// The sessions the caller opened (`opener`, ADR 0042 § 9), as `flux_session_broadcast` reads its
// children (manager-broadcast.ts).
const openedBy = (options: ManagerControlOptions, s: SessionSummary, caller: string): boolean =>
  options.sessions.get(s.session).opener === caller;

const matcher = async (
  options: ManagerControlOptions,
  caller: SessionRecord,
  filter: FleetFilter,
): Promise<(s: SessionSummary) => boolean> => {
  const { state, children } = filter;
  // An unknown or ambiguous name is refused with the candidates, as the open refuses it.
  const repo =
    filter.repo === undefined
      ? undefined
      : await (options.resolveRepo?.(filter.repo) ?? filter.repo);
  return (s) =>
    (repo === undefined || sameRepo(s.repo, repo)) &&
    (state === undefined || state.includes(s.state)) &&
    (children !== true || openedBy(options, s, caller.session));
};

const inDefault = (
  options: ManagerControlOptions,
  caller: SessionRecord,
  s: SessionSummary,
): boolean =>
  openedBy(options, s, caller.session) ||
  sameRepo(s.repo, caller.repo) ||
  managerAsks.listed(options.asks, s.session).length > 0;

export const fleetScope = async (
  options: ManagerControlOptions,
  caller: SessionRecord,
  filter: FleetFilter,
): Promise<FleetScope> => {
  const matches = await matcher(options, caller, filter);
  const listed = chainScope
    .listed(options.sessions, caller)
    .filter((s) => s.archived !== true && matches(s));
  if (filter.all === true || fleetFilter.filtered(filter)) return { shown: listed, hidden: 0 };
  const shown = listed.filter((s) => inDefault(options, caller, s));
  return { shown, hidden: listed.length - shown.length };
};
