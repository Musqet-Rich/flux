import { nudgeTexts } from '../src/nudge-texts.ts';
import type { SequenceHarness } from './sequence-host.ts';
import { sequenceHarness } from './sequence-host.ts';

// A `chain` manager's auto-compact (ADR 0042 § 12) over the nudge sequence harness: session `s1`
// made a `chain` manager on `harness`, with the chain gate open unless `gate` says otherwise.

const ended = { fromSend: true, unconsumed: false, errored: false };

export const autoHarness = {
  ended,
  compact: `/compact ${nudgeTexts.managerFocus}`,
  manager: (harness = 'claude', gate = true): SequenceHarness => {
    const h = sequenceHarness();
    h.tracker.db
      .prepare('UPDATE sessions SET chain = 1, agent = ? WHERE session = ?')
      .run(harness, 's1');
    h.tracker.tracker.auto?.connect({ chainGate: gate });
    return h;
  },
  prompts: (h: SequenceHarness): string[] => h.delivered.map((d) => d.prompt),
  row: (h: SequenceHarness): Record<string, unknown> | undefined =>
    h.tracker.db.prepare('SELECT * FROM auto_compact').get(),
  // The compaction's turn ends with a boundary at `post`, then the first reading after it.
  lands: async (h: SequenceHarness, post: number, reading: number): Promise<boolean> => {
    h.sequence.line({ events: [], compacted: { postTokens: post } });
    h.tracker.tracker.compacted('s1', post);
    const keep = await h.sequence.turnEnded(ended);
    h.read(reading);
    return keep;
  },
  // A write logged as the supervisor logs a held one, then held; `start` begins the sequence.
  hold: async (h: SequenceHarness, text: string, start: boolean): Promise<number> => {
    const seq = h.host.logUser(text).seq;
    const write = { seq, sender: { kind: 'operator' as const }, kind: 'write' as const };
    await h.sequence.hold({ ...write, prompt: text, files: [] }, start);
    return seq;
  },
};
