import type { RateWindow, SessionState } from '@flux/protocol';

import type { SessionRecord } from '../create-session-store.ts';

// Whether a wake may go to a manager now (ADR 0042 §§ 4, 7), pure. A wake is a daemon-originated
// send, so the manager must be a live `chain` session (not archived, not `down`) that is `idle`,
// or `ended` (the send respawns it with resume), with no write still waiting for a turn to take
// it. And not while its harness's last `rate_limit` shows a window at utilisation 1 before that
// window's `resetsAt`: then `until` is when the last such window resets. Shut only by an
// unconsumed write, `until` is a recheck after the turn binder's settle window (30 seconds),
// which forgets a folded write no echo settled (supervisor-turns.ts), with no event logged.
//
// Shut too while the manager's breaker is tripped (`paused`, § 11), until the operator resets it,
// and while § 12's deliveries pause is set (delivery passes both as `paused`). The operator hold
// (§ 5) is delivery's own check beside this one. Still to come: a due compaction going first
// (S2-18).

export interface GateInput {
  record: SessionRecord | null;
  state: SessionState;
  unconsumed: boolean;
  windows: readonly RateWindow[];
  paused?: boolean;
  now: number;
}

export type GateVerdict = { open: true } | { open: false; until: number | null };

const shut: GateVerdict = { open: false, until: null };

const recheckMs = 35_000;

const limitedUntil = (windows: readonly RateWindow[], now: number): number | null => {
  const resets = windows
    .filter((w) => w.utilisation >= 1)
    .map((w) => Date.parse(w.resetsAt))
    .filter((at) => at > now);
  return resets.length === 0 ? null : Math.max(...resets);
};

const judge = (g: GateInput): GateVerdict => {
  const r = g.record;
  if (r?.chain !== true || r.archived || r.down === true || g.paused === true) return shut;
  if (g.state !== 'idle' && g.state !== 'ended') return shut;
  if (g.unconsumed) return { open: false, until: g.now + recheckMs };
  const until = limitedUntil(g.windows, g.now);
  return until === null ? { open: true } : { open: false, until };
};

export const sendGate: { judge: typeof judge; limitedUntil: typeof limitedUntil } = {
  judge,
  limitedUntil,
};
