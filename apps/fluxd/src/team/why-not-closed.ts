import type { RefusedCode, SessionRow } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { isOperatorsToLook } from './is-operators-to-look.ts';
import { team } from './team.ts';

// In these its last turn went wrong, and nobody was asked anything. Its manager hears of it, and may
// leave it at that.
const mayStand = new Set<unknown>(['failed', 'cut']);

const needsSomebody = (log: LogStore, row: SessionRow): boolean => {
  const { run, why } = row.state ?? {};
  // It goes on by itself once it has an account.
  if (run === 'waiting_for_account') return true;
  return run === 'needs_you' && (!mayStand.has(why) || isOperatorsToLook(log, row));
};

// Why a manager may not close a session of its team now, if it may not (6-director, 3.4). The operator may
// settle one that asks something, but a manager would close it over a question that nobody has read.
// `isStopping`: the turn that runs is stopped first.
export const whyNotClosed = (
  log: LogStore,
  row: SessionRow,
  isStopping = false,
): RefusedCode | undefined => {
  const { run, doing = 'none' } = row.state ?? {};
  if (team.roleOf(log, row) === 'lead' && team.openUnder(log, row.session).length > 0) {
    return 'has_builders';
  }
  if (!isStopping && (doing !== 'none' || run === 'working')) return 'in_turn';
  const isNeedy = needsSomebody(log, row);
  // Of those that are held it is said whose they are.
  if (isNeedy && row.state?.why !== 'held') return 'needs_somebody';
  // What the agent is only to know is not among them.
  if (log.queue(row.session).length > 0) return 'messages_wait';
  return isNeedy ? 'needs_somebody' : undefined;
};
