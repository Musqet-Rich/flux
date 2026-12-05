import type { SessionState } from '@flux/protocol';

// A session's one state chip (ADR 0042 § 17), pure, by the chip precedence: needs you, down,
// crashed, paused, paused since restart, held, with manager, running, idle. "Needs you" is what reached the operator: the
// latched facts (attention-fold.ts) or an open ask of a session that is not routed, whose ask comes
// to the operator directly; a routed child's ask goes to its manager (§ 22 R1), so it shows as
// `with_manager` once the router has queued it. `paused`: its breaker is tripped (§ 11). `paused_since_restart`: a `chain`
// manager while § 12's box-wide deliveries pause is set, the row "resume all" shows on. `held` (the
// operator hold, § 5) is S2-14's input; until then it is never set.

export interface ChipInputs {
  state: SessionState;
  // It reports to a `chain` manager: its outcomes are routed (§ 5).
  routed: boolean;
  needsYou: boolean;
  crashed: boolean;
  down: boolean;
  // An entry about it is open (`queued` or `in_flight`) in its manager's inbox.
  withManager: boolean;
  paused?: boolean;
  pausedSinceRestart?: boolean;
  held?: boolean;
}

export type Chip =
  | 'needs_you'
  | 'down'
  | 'crashed'
  | 'paused'
  | 'paused_since_restart'
  | 'held'
  | 'with_manager'
  | 'running'
  | 'idle';

export const attentionChip = (i: ChipInputs): Chip => {
  if (i.needsYou || (i.state === 'waiting_user' && !i.routed)) return 'needs_you';
  if (i.down) return 'down';
  if (i.crashed) return 'crashed';
  if (i.paused === true) return 'paused';
  if (i.pausedSinceRestart === true) return 'paused_since_restart';
  if (i.held === true) return 'held';
  if (i.withManager) return 'with_manager';
  return i.state === 'running' || i.state === 'waiting_user' ? 'running' : 'idle';
};
