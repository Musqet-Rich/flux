import type { ContextLevel, Ephemeral, FluxSettings } from '@flux/protocol';

import type { Thresholds } from './context-level.ts';
import type { AutoCompact } from './auto-compact/create-auto-compact.ts';
import { contextLevel } from './context-level.ts';
import type { ExitEnd, IdleNote, Outcome, PushState } from './context-pushes.ts';
import { contextPushes } from './context-pushes.ts';
import { contextRearm } from './context-rearm.ts';
import type { PushMessage } from './create-notifier.ts';
import type { ContextState, SessionStore } from './create-session-store.ts';

// Context size, made visible and enforced (ADR 0042 § 20). A session's size is its latest
// main-agent `agent.context` reading, judged against the two thresholds into a level the box
// stores, shows and sends as a live `session.context` frame. Crossing into red from a reading
// pushes `context-red` once, since in step 1 no session has a `chain` manager to be told instead.
// `notified` records what has been told, `nudged` what a nudge sequence has done
// (create-context-sequence.ts), so a restart or a long idle neither repeats nor loses either.

export interface ContextSinks {
  emitEphemeral: (message: Ephemeral) => void;
  push: (message: PushMessage) => Promise<void>;
  // The router (ADR 0042 § 20): a rise past `notified` for a routed session becomes a digest
  // `context-high` entry for its manager instead of a push; true when it did. With `failed`, a
  // nudge sequence's failure or still-red push, made whatever the ancestry: the entry is waking.
  routeHigh?: (session: string, level: 'high' | 'red', tokens: number, failed?: Outcome) => boolean;
  // The idle push a failure push was folded into went, or was dropped: the router releases the
  // session's held entry (§ 20).
  released?: (session: string, pushed: boolean) => void;
}

// How a nudge sequence's compaction step ended: its outcome, the highest level seen from its start
// to that end, why it failed, and whether its result is folded into the exchange's last push.
export interface SequenceEnd {
  outcome: 'succeeded' | 'failed';
  seen: ContextLevel;
  cause?: string;
  fold: boolean;
}

export interface ContextTracker {
  // The sinks exist only once the notifier and the transport do; until then nothing is sent.
  connect: (sinks: ContextSinks) => void;
  // One main-agent model call's prompt size, the model's window when known, and whether the turn
  // it belongs to is the operator's (their write started or may have joined it, or they answered
  // its ask). A reading inside a nudge sequence only updates the size and the mark. Returns the
  // level now shown.
  reading: (
    session: string,
    tokens: number,
    window: number | undefined,
    operator: boolean,
    inSequence?: boolean,
  ) => ContextLevel;
  // A successful main-agent compaction; `postTokens` when the harness reports it.
  compacted: (session: string, postTokens?: number) => void;
  // The daemon sent a turn this much input (an estimate in tokens); taken off the first reading
  // after a compaction, which carries it.
  sent: (session: string, estimate: number) => void;
  // A turn-starting write now would be nudged first: the level is above `nudged`, and no
  // compaction's first reading is still pending.
  nudgeDue: (session: string) => boolean;
  // A nudge sequence's compaction step ended (create-context-sequence.ts).
  sequenceEnded: (session: string, end: SequenceEnd) => void;
  // A turn ended: the size to stamp on its `turn.ended`, and a frame for open devices.
  turnEnded: (session: string) => number | undefined;
  // `sessions.clear`: no size, and both levels re-armed.
  cleared: (session: string) => void;
  // The model may have changed (`sessions.restart` with another model, a `/model`): the stored
  // window no longer applies until the next reading names it.
  windowCleared: (session: string) => void;
  // A threshold changed: every session is levelled again at once, silently.
  relevelAll: () => void;
  // The agent process exited: a note for an idle push that will not come is dropped. One carrying
  // a folded push is kept when a nudge sequence carries on past the exit (its idle push will
  // come), and pushed on its own after a crash nobody caused (context-pushes.ts).
  exited: (session: string, end?: ExitEnd) => void;
  // A line for the session's idle push, once (context-pushes.ts).
  idleNote: (session: string) => IdleNote | null;
  // A `chain` manager's auto-compact (ADR 0042 § 12), when the daemon runs one.
  auto?: AutoCompact;
}

export interface ContextTrackerOptions {
  sessions: SessionStore;
  settings: { get: () => FluxSettings };
  now?: () => Date;
  auto?: AutoCompact;
}

const thresholdsOf = (flux: FluxSettings): Thresholds => ({
  high: flux.contextHighTokens ?? contextLevel.defaults.high,
  red: flux.contextRedTokens ?? contextLevel.defaults.red,
});

const frame = (session: string, c: ContextState, ring: boolean): Ephemeral => ({
  type: 'session.context',
  session,
  ...(c.tokens === null ? {} : { contextTokens: c.tokens }),
  contextLevel: c.level,
  ...(ring ? { ring: true } : {}),
});

interface Tracker {
  options: ContextTrackerOptions;
  sinks: ContextSinks | null;
  pushes: PushState;
  // Sessions whose stored window a `/model` or a restart onto another model dropped, until their
  // next reading: only for them is a rise the new window alone makes silent. A session that never
  // stored one (its first reading, or the first after an upgrade) is judged by the new window.
  modelChanged: Set<string>;
  // The input estimate for the first reading after a compaction, by session.
  estimates: Map<string, number>;
  // Sessions whose pending compaction was a nudge sequence's: red at its first reading pushes.
  stillRedCheck: Set<string>;
  // Sessions with a failure or still-red push folded into their next idle push, at the level it
  // names: counted as heard (`pushed`) only once that push goes. A fold dropped unsent (an
  // interrupt, `/clear`) leaves `pushed` lower than main did, which raised it at the fold: § 20
  // counts only a push actually sent, and only the drop rules read `pushed`.
  folded: Map<string, ContextLevel>;
}

const thresholds = (tr: Tracker): Thresholds => thresholdsOf(tr.options.settings.get());

const emit = (tr: Tracker, session: string, c: ContextState, ring = false): void => {
  tr.sinks?.emitEphemeral(frame(session, c, ring));
};

// What was told about the session is raised to `level` when the phone heard of it.
const told = (c: ContextState, level: ContextLevel, outcome: Outcome): ContextState => ({
  ...c,
  notified: contextLevel.max(c.notified, level),
  pushed: outcome === 'none' ? c.pushed : contextLevel.max(c.pushed, level),
});

// A reading is judged against the window in force before it (the 20% rule too), so a rise only its
// new window produces (after `/model` or a restart onto another model) is silent; a level the new
// window lowers lowers `notified` straight to it, as a threshold change would. `prior` is that
// window: the stored one, or the new one when none was ever stored.
const judge = (
  c: ContextState,
  tokens: number,
  window: number | null,
  prior: number | null,
  t: Thresholds,
) => {
  const before = contextLevel.of(tokens, t, prior);
  const after = contextLevel.of(tokens, t, window);
  let notified = contextLevel.lowered(c.notified, tokens, t, prior);
  const crossed = before === 'red' && notified !== 'red';
  if (window !== prior && contextLevel.rank(after) < contextLevel.rank(before)) {
    notified = contextLevel.min(notified, after);
  }
  const rose = contextLevel.rank(after) > contextLevel.rank(notified);
  notified = contextLevel.max(notified, after);
  const nudged = contextLevel.lowered(c.nudged, tokens, t, prior);
  const next = { ...c, notified, nudged, pushed: contextLevel.min(c.pushed, notified) };
  return { after, next, crossed, rose };
};

// A nudge sequence's failure or still-red push (§ 20): a routed session's manager gets a waking
// entry too; a folded push is not yet heard, so `pushed` waits for the idle push carrying it.
const failure = (tr: Tracker, session: string, level: ContextLevel, tokens: number, o: Outcome) => {
  if (level !== 'ok') tr.sinks?.routeHigh?.(session, level, tokens, o);
  if (o === 'folded')
    tr.folded.set(session, contextLevel.max(tr.folded.get(session) ?? 'ok', level));
  return o === 'folded' ? 'none' : o;
};

// The idle push carrying a folded failure push went (`pushed`) or was dropped (§ 20).
const release = (tr: Tracker, session: string, pushed: boolean): void => {
  const level = tr.folded.get(session);
  if (level === undefined) return;
  tr.folded.delete(session);
  // Only `pushed` moves, and never past `notified`: a re-level since the fold (a threshold or
  // window change) may have lowered it, and the next real crossing must still push.
  const c = tr.options.sessions.context(session);
  const heard = contextLevel.max(c.pushed, contextLevel.min(level, c.notified));
  if (pushed) tr.options.sessions.setContext(session, { ...c, pushed: heard });
  tr.sinks?.released?.(session, pushed);
};

// A rise past what was told, for a routed session, is its manager's entry (ADR 0042 § 20).
const routed = (tr: Tracker, session: string, level: ContextLevel, tokens: number): boolean =>
  level !== 'ok' && (tr.sinks?.routeHigh?.(session, level, tokens) ?? false);

// An ordinary reading: growth re-arms first, then the crossing push (archived sessions are
// levelled but never pushed).
const ordinary = (
  tr: Tracker,
  session: string,
  tokens: number,
  window: number | null,
  op: boolean,
) => {
  const { sessions } = tr.options;
  const c = sessions.context(session);
  const t = thresholds(tr);
  const prior = c.window ?? (tr.modelChanged.has(session) ? null : window);
  tr.modelChanged.delete(session);
  const grown = contextRearm.grow(c, tokens, t, prior);
  const { after, next, crossed, rose } = judge(grown, tokens, window, prior, t);
  const red = contextLevel.effective(t, prior).red;
  const live = !sessions.get(session).archived;
  const entry = rose && live && routed(tr, session, after, tokens);
  // A `chain` manager whose due compaction will run first is not pushed at the crossing (§ 12),
  // and red is not recorded as told, so a red reading once auto-compact no longer holds it back
  // (switched off, or a failure's trigger above red) still crosses and pushes.
  const quiet = crossed && (tr.options.auto?.quiet(session) ?? false);
  const outcome =
    crossed && live && !entry && !quiet
      ? contextPushes.crossing(tr.pushes, session, tokens, red, op)
      : 'none';
  const judged = contextRearm.spendRaised(grown, next);
  const heard = told(judged, after, outcome);
  const stored: ContextState = {
    ...heard,
    ...(quiet ? { notified: contextLevel.min(heard.notified, 'high') } : {}),
    tokens,
    held: null,
    level: after,
    window,
  };
  sessions.setContext(session, stored);
  if (outcome === 'pushed' || stored.level !== c.level)
    emit(tr, session, stored, outcome === 'pushed');
};

// The first reading after a successful compaction is judged only as the post-compaction size; a
// nudge sequence's compaction that leaves it red pushes (or folds into the operator's turn).
const afterCompaction = (
  tr: Tracker,
  session: string,
  tokens: number,
  window: number | null,
  op: boolean,
) => {
  const { sessions } = tr.options;
  const c = { ...sessions.context(session), window: sessions.context(session).window ?? window };
  const floor = c.tokens === c.held ? 0 : (c.tokens ?? 0);
  const estimate = tr.estimates.get(session) ?? 0;
  tr.estimates.delete(session);
  const t = thresholds(tr);
  const { size, level, next } = contextRearm.postCompaction(c, tokens, floor, estimate, t);
  tr.options.auto?.landed(session, size);
  let stored: ContextState = {
    ...next,
    tokens,
    held: null,
    level: contextLevel.of(tokens, t, window),
    window,
  };
  let ring = false;
  if (tr.stillRedCheck.delete(session) && level === 'red' && !sessions.get(session).archived) {
    const outcome = contextPushes.sequence(tr.pushes, session, contextPushes.stillRed(size), op);
    stored = told(stored, level, failure(tr, session, level, size, outcome));
    ring = outcome === 'pushed';
  }
  sessions.setContext(session, stored);
  if (ring || stored.level !== c.level) emit(tr, session, stored, ring);
};

const inSequence = (tr: Tracker, session: string, tokens: number, window: number | null) => {
  const { sessions } = tr.options;
  const c = sessions.context(session);
  const level = contextLevel.of(tokens, thresholds(tr), window);
  const stored: ContextState = { ...c, tokens, held: null, level, window };
  sessions.setContext(session, stored);
  if (level !== c.level) emit(tr, session, stored);
};

const reading = (
  tr: Tracker,
  session: string,
  tokens: number,
  window: number | null,
  operator: boolean,
  sequence: boolean,
): ContextLevel => {
  const pending = tr.options.sessions.context(session).held !== null;
  if (pending) afterCompaction(tr, session, tokens, window, operator);
  else if (sequence) inSequence(tr, session, tokens, window);
  else ordinary(tr, session, tokens, window, operator);
  return tr.options.sessions.context(session).level;
};

// The level and every rule read the size from before the compaction until the first reading
// after it, since `postTokens` leaves out the system prompt and tools; it is only shown.
const compacted = (tr: Tracker, session: string, postTokens: number | undefined): void => {
  const { sessions } = tr.options;
  const c = sessions.context(session);
  const now = (tr.options.now ?? (() => new Date()))();
  // A note from before the compaction no longer describes the session.
  tr.pushes.notes.delete(session);
  release(tr, session, false);
  tr.estimates.delete(session);
  sessions.setContext(session, {
    ...c,
    held: c.held ?? c.tokens,
    tokens: postTokens ?? c.held ?? c.tokens,
    compactedAt: now.toISOString(),
  });
};

// A failed compaction step pushes (or folds) unless the level, re-judged now, is ok; a successful
// one is judged at its first reading.
const sequenceEnded = (tr: Tracker, session: string, end: SequenceEnd): void => {
  const { sessions } = tr.options;
  const c = sessions.context(session);
  if (end.outcome === 'succeeded') {
    sessions.setContext(session, contextRearm.sequenceEnded(c, end.seen, null));
    if (c.held !== null) tr.stillRedCheck.add(session);
    return;
  }
  const size = c.held ?? c.tokens ?? 0;
  let next = contextRearm.sequenceEnded(c, end.seen, size);
  const level = contextLevel.of(size, thresholds(tr), c.window);
  let ring = false;
  if (level !== 'ok' && !sessions.get(session).archived) {
    const summary = contextPushes.failed(end.cause ?? 'no compaction boundary', size);
    const outcome = contextPushes.sequence(tr.pushes, session, summary, end.fold);
    next = told(next, level, failure(tr, session, level, size, outcome));
    ring = outcome === 'pushed';
  }
  sessions.setContext(session, next);
  if (ring) emit(tr, session, next, true);
};

const turnEnded = (tr: Tracker, session: string): number | undefined => {
  const c = tr.options.sessions.context(session);
  if (c.tokens !== null) emit(tr, session, c);
  return c.held ?? c.tokens ?? undefined;
};

const cleared = (tr: Tracker, session: string): void => {
  const { sessions } = tr.options;
  const c = sessions.context(session);
  const next: ContextState = {
    ...c,
    tokens: null,
    held: null,
    level: 'ok',
    notified: 'ok',
    nudged: 'ok',
    pushed: 'ok',
    baseline: null,
    rearm: { notified: false, nudged: false },
  };
  sessions.setContext(session, next);
  tr.pushes.notes.delete(session);
  release(tr, session, false);
  tr.estimates.delete(session);
  tr.stillRedCheck.delete(session);
  tr.options.auto?.cleared(session);
  emit(tr, session, next);
};

// `nudged` is left alone: only the 20% and growth rules lower it, so switching model away and
// back does not re-run a sequence the operator's own switch triggered.
const windowCleared = (tr: Tracker, session: string): void => {
  const { sessions } = tr.options;
  const c = sessions.context(session);
  const level = contextLevel.of(c.held ?? c.tokens, thresholds(tr), null);
  const notified = contextLevel.min(c.notified, level);
  const pushed = contextLevel.min(c.pushed, notified);
  sessions.setContext(session, { ...c, window: null, level, notified, pushed });
  tr.modelChanged.add(session);
  if (level !== c.level) emit(tr, session, { ...c, level });
};

// Archived sessions and those whose worktree is gone included: all silently, and the mark is
// sent for every session with a size, so a second device follows the change.
const relevelAll = (tr: Tracker): void => {
  const { sessions } = tr.options;
  const t = thresholds(tr);
  for (const { session } of sessions.list()) {
    const c = sessions.context(session);
    const level = contextLevel.of(c.held ?? c.tokens, t, c.window);
    const nudged = contextLevel.min(c.nudged, level);
    const pushed = contextLevel.min(c.pushed, level);
    const next: ContextState = { ...c, level, notified: level, nudged, pushed };
    sessions.setContext(session, next);
    // A threshold change's rise is silent, but its entry, being digest, is still routed (§ 20).
    const rose = contextLevel.rank(level) > contextLevel.rank(c.notified);
    if (rose && !sessions.get(session).archived)
      routed(tr, session, level, c.held ?? c.tokens ?? 0);
    if (c.tokens !== null) emit(tr, session, next);
  }
};

const nudgeDue = (tr: Tracker, session: string): boolean => {
  const c = tr.options.sessions.context(session);
  return c.held === null && contextLevel.rank(c.level) > contextLevel.rank(c.nudged);
};

// A folded failure push still waiting (the sequence carries on) keeps its entry held.
const exited = (tr: Tracker, session: string, end: ExitEnd): void => {
  const sent = contextPushes.exited(tr.pushes, session, end);
  if (!tr.pushes.notes.has(session)) release(tr, session, sent);
};

// A note that forces its push is always sent with it (create-notifier.ts).
const idleNote = (tr: Tracker, session: string): IdleNote | null => {
  const note = tr.pushes.notes.get(session) ?? null;
  tr.pushes.notes.delete(session);
  if (note?.force === true) release(tr, session, true);
  return note;
};

export const createContextTracker = (options: ContextTrackerOptions): ContextTracker => {
  const pushes: PushState = { settings: options.settings, push: null, notes: new Map() };
  const tr: Tracker = {
    options,
    sinks: null,
    pushes,
    modelChanged: new Set<string>(),
    estimates: new Map<string, number>(),
    stillRedCheck: new Set<string>(),
    folded: new Map<string, ContextLevel>(),
  };
  return {
    ...(options.auto === undefined ? {} : { auto: options.auto }),
    connect: (sinks) => {
      tr.sinks = sinks;
      pushes.push = sinks.push;
    },
    reading: (session, tokens, window, operator, sequence = false) =>
      reading(tr, session, tokens, window ?? null, operator, sequence),
    compacted: (session, postTokens) => {
      compacted(tr, session, postTokens);
    },
    sent: (session, estimate) => {
      if (options.sessions.context(session).held !== null) tr.estimates.set(session, estimate);
    },
    nudgeDue: (session) => nudgeDue(tr, session),
    sequenceEnded: (session, end) => {
      sequenceEnded(tr, session, end);
    },
    turnEnded: (session) => turnEnded(tr, session),
    cleared: (session) => {
      cleared(tr, session);
    },
    windowCleared: (session) => {
      windowCleared(tr, session);
    },
    relevelAll: () => {
      relevelAll(tr);
    },
    exited: (session, end = 'caused') => {
      exited(tr, session, end);
    },
    idleNote: (session) => idleNote(tr, session),
  };
};
