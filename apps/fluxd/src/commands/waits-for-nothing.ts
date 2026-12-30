import type { Draft } from '../log/log-store.ts';
import type { SessionLog } from '../session/session-log.ts';

// Why no turn may start, as somebody has to do something about who pays or about the agent.
const reasons = new Set<unknown>([
  'no_account',
  'sign_in',
  'other_account',
  'no_answer',
  'unusable_agent',
]);

// It waited only because of something that is gone, and no later look would say otherwise. After a turn
// that ran out it is the turn that waits.
export const waitsForNothing = (log: SessionLog): Draft[] => {
  const { why, turn } = log.state() ?? {};
  if (!reasons.has(why) || turn?.how === 'out') return [];
  return [log.change({ run: 'finished', why: null, foundSignIns: null })];
};
