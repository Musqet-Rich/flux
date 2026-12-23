import type { FluxEvent } from '@flux/protocol';

import type { LogFold } from './log-fold.ts';
import { logFold } from './log-fold.ts';

// The messages the box sent the agent itself (ADR 0042 §§ 4, 20, ADR 0063 § 6): a compaction
// sequence's warning, notes nudge and `/compact`, the resume after a compaction, a manager's
// `/compact` and, in logs from before 2.0, the agent's own `flux_compact`. Each is logged as a
// `msg.user`; the screen shows those rows as the box's, not as the operator's bubbles. A row
// whose `from` is `self`, or `update` (ADR 0048 § 6), is the box's wherever it sits: the warning
// folded into a running turn, and a resume turn that carries the warned turn's senders. An older
// row with no `from` is told by the `turn.started` of the turn it starts saying `["self"]`.
//
// A `turn.started` follows its own message straight away, except the agent's own `/compact`
// (before 2.0), logged while the turn that called it runs and taken by the next turn. So a `self` turn takes
// a top-level message no turn has followed yet: the latest `/compact` (a write folded into the
// calling turn may be logged after it), else the earliest one in the box's voice (`Flux:`), else
// the latest. A held write (`deferred`) is never the box's own.

export interface SelfTurns {
  // Top-level messages logged since the last `turn.started`, oldest first.
  unbound: { seq: number; text: string }[];
  rows: Set<number>;
}

const isCompact = (text: string): boolean => /^\/compact(?:\s|$)/u.test(text.trim());

const isBoxVoice = (text: string): boolean => text.trimStart().startsWith('Flux:');

const isSelf = (provenance: string[] | undefined): boolean =>
  provenance?.length === 1 && provenance[0] === 'self';

const bind = (acc: SelfTurns, self: boolean): SelfTurns => {
  const own =
    acc.unbound.findLast((row) => isCompact(row.text)) ??
    acc.unbound.find((row) => isBoxVoice(row.text)) ??
    acc.unbound.at(-1);
  acc.unbound = [];
  if (!self || own === undefined) return acc;
  acc.rows.add(own.seq);
  return { unbound: acc.unbound, rows: acc.rows };
};

const fold: LogFold<SelfTurns> = {
  init: () => ({ unbound: [], rows: new Set() }),
  step: (acc, event) => {
    if (event.parent !== undefined) return acc;
    if (logFold.isOf(event, 'msg.user') && event.payload.deferred !== true) {
      acc.unbound.push({ seq: event.seq, text: event.payload.text });
      return acc;
    }
    if (logFold.isOf(event, 'turn.started')) return bind(acc, isSelf(event.payload.provenance));
    return acc;
  },
};

const boxes = new Set(['self', 'update']);

const isSelfRow = (acc: SelfTurns, event: FluxEvent): boolean =>
  logFold.isOf(event, 'msg.user') &&
  (boxes.has(event.payload.from ?? '') || acc.rows.has(event.seq));

export const selfTurns: { fold: typeof fold; isSelfRow: typeof isSelfRow } = {
  fold,
  isSelfRow,
};
