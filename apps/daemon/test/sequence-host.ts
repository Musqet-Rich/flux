import type { FluxEvent } from '@flux/protocol';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createCommentStore } from '../src/create-comment-store.ts';
import type {
  ContextSequence,
  SequenceHost,
  SequenceLimits,
} from '../src/create-context-sequence.ts';
import { createContextSequence } from '../src/create-context-sequence.ts';
import { createHeldStore } from '../src/create-held-store.ts';
import type { SendFrom } from '../src/supervisor-types.ts';
import { contextTrackerHarness } from './context-tracker-harness.ts';

// A nudge sequence (ADR 0042 § 20) over the real tracker, session, event-log and held-write
// stores, with the supervisor's side recorded: what it was asked to deliver, interrupt or report
// idle. Session `s1` is a Claude session whose worktree exists; a test sets its size.

export interface Delivered {
  prompt: string;
  from: SendFrom;
  starts: boolean;
}

export interface SequenceHarness {
  sequence: ContextSequence;
  host: SequenceHost;
  delivered: Delivered[];
  interrupts: number[];
  idles: number[];
  emitted: FluxEvent[];
  setStarted: (on: boolean) => void;
  // Sets the size `s1` was last read at, as a reading outside any sequence would.
  read: (tokens: number) => void;
  tracker: ReturnType<typeof contextTrackerHarness>;
}

export const sequenceHarness = (
  limits?: SequenceLimits,
  tools?: { mode: 'none' },
): SequenceHarness => {
  const t = contextTrackerHarness();
  const worktree = mkdtempSync(join(tmpdir(), 'flux-seq-'));
  t.db
    .prepare('UPDATE sessions SET worktree = ?, tools = ? WHERE session = ?')
    .run(worktree, tools === undefined ? null : JSON.stringify(tools), 's1');
  const held = createHeldStore(t.db);
  const log = t.log;
  const delivered: Delivered[] = [];
  const interrupts: number[] = [];
  const idles: number[] = [];
  const emitted: FluxEvent[] = [];
  let started = false;
  const host: SequenceHost = {
    session: 's1',
    worktree,
    record: () => t.sessions.get('s1'),
    held,
    tracker: t.tracker,
    lastSeq: () => log.lastSeq('s1'),
    logUser: (text) => log.append('s1', { type: 'msg.user', payload: { text } }),
    deliver: (prompt, _files, from, starts) => {
      delivered.push({ prompt, from, starts });
      started = false;
      return Promise.resolve();
    },
    interrupt: () => void interrupts.push(log.lastSeq('s1')),
    started: () => started,
    idle: () => void idles.push(log.lastSeq('s1')),
    serial: (work) => void work(),
    drops: { log, held, comments: createCommentStore(t.db), emit: (e) => void emitted.push(e) },
  };
  return {
    sequence: createContextSequence(host, limits ?? { stepMs: 600_000, commandMs: 30_000 }),
    host,
    delivered,
    interrupts,
    idles,
    emitted,
    setStarted: (on) => void (started = on),
    read: (tokens) => {
      t.tracker.reading('s1', tokens, undefined, false);
    },
    tracker: t,
  };
};
