import type { SessionState } from '@flux/protocol';

// A session's one state chip (ADR 0042 § 17), pure, by the chip precedence: needs you, down,
// crashed, paused, held, with manager, running, idle. "Needs you" is what reached the operator: the
// latched facts (attention-fold.ts) or an open ask of a session that is not routed, whose ask comes
// to the operator directly; a routed child's ask goes to its manager (§ 22 R1), so it shows as
// `with_manager` once the router has queued it. `paused` (the breaker, § 11) and `held` (the
// operator hold, § 5) are their slices' inputs (S2-16, S2-14); until then they are never set.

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
  held?: boolean;
}

export type Chip =
  | 'needs_you'
  | 'down'
  | 'crashed'
  | 'paused'
  | 'held'
  | 'with_manager'
  | 'running'
  | 'idle';

export const attentionChip = (i: ChipInputs): Chip => {
  if (i.needsYou || (i.state === 'waiting_user' && !i.routed)) return 'needs_you';
  if (i.down) return 'down';
  if (i.crashed) return 'crashed';
  if (i.paused === true) return 'paused';
  if (i.held === true) return 'held';
  if (i.withManager) return 'with_manager';
  return i.state === 'running' || i.state === 'waiting_user' ? 'running' : 'idle';
};
