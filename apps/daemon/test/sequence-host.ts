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
  // Each delivery's senders, when the sequence named them (a held batch, a resume turn).
  senders: (SendFrom[] | undefined)[];
  interrupts: number[];
  idles: number[];
  emitted: FluxEvent[];
  setStarted: (on: boolean) => void;
  // The running turn's sources, as the supervisor's provenance would give them.
  setSources: (sources: string[]) => void;
  // The next delivery throws, as a spawn that fails would.
  failNext: () => void;
  // Counts a close, as the supervisor's archive or restart does.
  close: () => void;
  // Work for the line queue waits in `queued` until a test runs it, as it would behind a line.
  deferSerial: () => void;
  queued: (() => Promise<void>)[];
  // Sets the size `s1` was last read at, as a reading outside any sequence would.
  read: (tokens: number) => void;
  tracker: ReturnType<typeof contextTrackerHarness>;
}

// The supervisor's side, recording what it is asked to do; `flags` lets a test say a turn started,
// make the next delivery fail, or count a close.
interface Flags {
  started: boolean;
  sources: string[];
  fail: boolean;
  closes: number;
  defer: boolean;
}

type Recorded = Pick<
  SequenceHarness,
  'delivered' | 'senders' | 'interrupts' | 'idles' | 'emitted' | 'queued'
>;

const hostOf = (
  t: ReturnType<typeof contextTrackerHarness>,
  worktree: string,
  flags: Flags,
  rec: Recorded,
): SequenceHost => {
  const { log } = t;
  const held = createHeldStore(t.db);
  return {
    session: 's1',
    worktree,
    record: () => t.sessions.get('s1'),
    held,
    tracker: t.tracker,
    lastSeq: () => log.lastSeq('s1'),
    logUser: (text) => log.append('s1', { type: 'msg.user', payload: { text } }),
    turnSources: () => flags.sources,
    deliver: (prompt, _files, from, starts, senders) => {
      if (flags.fail) {
        flags.fail = false;
        return Promise.reject(new TypeError('spawn failed'));
      }
      rec.delivered.push({ prompt, from, starts });
      rec.senders.push(senders);
      // A write folded into the running turn leaves that turn running.
      if (starts) flags.started = false;
      return Promise.resolve(true);
    },
    closes: () => flags.closes,
    interrupt: () => void rec.interrupts.push(log.lastSeq('s1')),
    started: () => flags.started,
    idle: () => void rec.idles.push(log.lastSeq('s1')),
    serial: (work) => {
      if (flags.defer) rec.queued.push(work);
      else void work();
    },
    drops: { log, held, comments: createCommentStore(t.db), emit: (e) => void rec.emitted.push(e) },
  };
};

export const sequenceHarness = (
  limits?: SequenceLimits,
  tools?: { mode: 'none' },
): SequenceHarness => {
  const t = contextTrackerHarness();
  const worktree = mkdtempSync(join(tmpdir(), 'flux-seq-'));
  t.db
    .prepare('UPDATE sessions SET worktree = ?, tools = ? WHERE session = ?')
    .run(worktree, tools === undefined ? null : JSON.stringify(tools), 's1');
  const flags: Flags = { started: false, sources: [], fail: false, closes: 0, defer: false };
  const rec: Recorded = {
    delivered: [],
    senders: [],
    interrupts: [],
    idles: [],
    emitted: [],
    queued: [],
  };
  const host = hostOf(t, worktree, flags, rec);
  return {
    sequence: createContextSequence(host, limits ?? { stepMs: 600_000, commandMs: 30_000 }),
    host,
    ...rec,
    setStarted: (on) => void (flags.started = on),
    setSources: (sources) => void (flags.sources = sources),
    failNext: () => void (flags.fail = true),
    close: () => void (flags.closes += 1),
    deferSerial: () => void (flags.defer = true),
    read: (tokens) => {
      t.tracker.reading('s1', tokens);
    },
    tracker: t,
  };
};
