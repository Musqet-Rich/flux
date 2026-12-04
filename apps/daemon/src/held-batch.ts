import type { HeldWrite, Sender } from './create-held-store.ts';
import type { AttachedRecord, SendFrom } from './supervisor-types.ts';

// The held writes of a nudge sequence go out as one turn of their own (ADR 0042 § 20): their
// texts in arrival order, the operator's last, so a manager's write never lands after the
// operator's steer; the attachments are the union; the turn is the operator's if any write was,
// and its provenance carries every sender (ADR 0042 § 4).

export interface Batch {
  prompt: string;
  files: AttachedRecord[];
  from: SendFrom;
  senders?: SendFrom[];
  // The held writes' `msg.user` seqs, for the turn's `turn.started` (turn-provenance.ts).
  seqs?: number[];
}

const fromOf = (sender: Sender): SendFrom => {
  if (sender.kind === 'manager') return { manager: sender.manager };
  return sender.kind;
};

const batch = (writes: HeldWrite[]): Batch => {
  const operator = writes.filter((w) => w.sender.kind === 'operator');
  const others = writes.filter((w) => w.sender.kind !== 'operator');
  const ordered = [...others, ...operator];
  const files = new Map<string, AttachedRecord>();
  for (const write of ordered) for (const file of write.files) files.set(file.id, file);
  const last = ordered.at(-1);
  return {
    prompt: ordered.map((w) => w.prompt).join('\n\n'),
    files: [...files.values()],
    from: last === undefined ? 'other' : fromOf(last.sender),
    senders: ordered.map((w) => fromOf(w.sender)),
    seqs: ordered.map((w) => w.seq),
  };
};

export const heldBatch: { batch: typeof batch; fromOf: typeof fromOf } = { batch, fromOf };
