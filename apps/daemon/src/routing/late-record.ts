import { entryText } from './entry-text.ts';
import type { Drafts } from './route-drafts.ts';
import type { TurnTally } from './turn-tally.ts';

// A `chain` manager's last judged turn for § 6's late completion (ADR 0042, late-completion.ts),
// kept as JSON in `routing_marks.late_turn` so a turn from before a restart is judged after it
// (§ 12). `read` gives null for a value it can't trust, as if no turn were recorded.

export interface TurnRecord {
  // A waking entry, or a `stopped`, already went for the turn (or late completion fired).
  woke: boolean;
  // It ended with a `done`: `text` is that report; otherwise § 19's `stopped` text.
  done: boolean;
  text: string;
  replySeq?: number;
  // Its question is a § 19 repeat.
  repeat: boolean;
}

const of = (drafts: Drafts, t: TurnTally): TurnRecord => {
  const o = drafts.outcome;
  // A typed report decided the turn (ADR 0063 § 5.1): late completion never judges it again.
  const woke =
    o === undefined ||
    o.typed === true ||
    drafts.copies.some((c) => c.waking || c.kind === 'stopped');
  const done = o?.kind === 'done';
  const summaries = t.notifies.map((n) => n.summary);
  const text = done ? (o?.text ?? '') : entryText.stopped(t.reply?.text ?? '', summaries);
  const reply = o?.replySeq === undefined ? {} : { replySeq: o.replySeq };
  return { woke, done, text, repeat: o?.asked === 'repeat', ...reply };
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const parse = (json: string): unknown => {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
};

const read = (json: string | null): TurnRecord | null => {
  const v = json === null ? null : parse(json);
  if (!isRecord(v)) return null;
  const { woke, done, text, replySeq, repeat } = v;
  if (typeof woke !== 'boolean' || typeof done !== 'boolean' || typeof repeat !== 'boolean') {
    return null;
  }
  if (typeof text !== 'string') return null;
  const reply = typeof replySeq === 'number' ? { replySeq } : {};
  return { woke, done, text, repeat, ...reply };
};

export const lateRecord: {
  of: typeof of;
  read: typeof read;
  write: (r: TurnRecord) => string;
} = { of, read, write: (r) => JSON.stringify(r) };
