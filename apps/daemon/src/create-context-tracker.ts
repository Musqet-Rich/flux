import type { ContextLevel, Ephemeral, FluxSettings } from '@flux/protocol';

import type { Thresholds } from './context-level.ts';
import type { AutoCompact } from './auto-compact/create-auto-compact.ts';
import { denyDefault } from './compaction-guard/deny-default.ts';
import { contextLevel } from './context-level.ts';
import { contextRearm } from './context-rearm.ts';
import type { ContextState, SessionStore } from './create-session-store.ts';

// Context size, made visible and enforced (ADR 0042 § 20). A session's size is its latest
// main-agent `agent.context` reading, judged against the two thresholds into a level the box
// stores, shows and sends as a live `session.context` frame. Context housekeeping is never pushed
// (ADR 0060 § 1): the level is the device's mark, and a routed session's manager is told with a
// `context-high` entry. `notified` records what has been told, `nudged` what a nudge sequence has
// done (create-context-sequence.ts), so a restart or a long idle neither repeats nor loses either.

export interface ContextSinks {
  emitEphemeral: (message: Ephemeral) => void;
  // The router (ADR 0042 § 20): a rise past `notified` for a routed session becomes a digest
  // `context-high` entry for its manager; true when it did. With `failed`, a nudge sequence's
  // compaction failed or left the session red: the entry is waking.
  routeHigh?: (session: string, level: 'high' | 'red', tokens: number, failed?: boolean) => boolean;
}

// How a nudge sequence's compaction step ended: its outcome, and the highest level seen from its
// start to that end.
export interface SequenceEnd {
  outcome: 'succeeded' | 'failed';
  seen: ContextLevel;
}

export interface ContextTracker {
  // The sinks exist only once the notifier and the transport do; until then nothing is sent.
  connect: (sinks: ContextSinks) => void;
  // One main-agent model call's prompt size, and the model's window when known. A reading inside a
  // nudge sequence only updates the size and the mark. Returns the level now shown.
  reading: (session: string, tokens: number, window?: number, inSequence?: boolean) => ContextLevel;
  // A successful main-agent compaction; `postTokens` when the harness reports it.
  compacted: (session: string, postTokens?: number) => void;
  // The daemon sent a turn this much input (an estimate in tokens); taken off the first reading
  // after a compaction, which carries it.
  sent: (session: string, estimate: number) => void;
  // A turn-starting write now would be nudged first: the level is above `nudged`, and no
  // compaction's first reading is still pending.
  nudgeDue: (session: string) => boolean;
  // The size is over the deny threshold (ADR 0063 § 6.5), so the compaction guard denies the
  // running turn's tool calls; never while a compaction's first reading is still pending.
  overDeny: (session: string) => boolean;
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

// No frame carries `ring` any more: nothing about context is pushed, so nothing rings for it.
const frame = (session: string, c: ContextState): Ephemeral => ({
  type: 'session.context',
  session,
  ...(c.tokens === null ? {} : { contextTokens: c.tokens }),
  contextLevel: c.level,
});

interface Tracker {
  options: ContextTrackerOptions;
  sinks: ContextSinks | null;
  // Sessions whose stored window a `/model` or a restart onto another model dropped, until their
  // next reading: only for them is a rise the new window alone makes silent. A session that never
  // stored one (its first reading, or the first after an upgrade) is judged by the new window.
  modelChanged: Set<string>;
  // The input estimate for the first reading after a compaction, by session.
  estimates: Map<string, number>;
  // Sessions whose pending compaction was a nudge sequence's: red at its first reading is a
  // failure.
  stillRedCheck: Set<string>;
}

const thresholds = (tr: Tracker): Thresholds => thresholdsOf(tr.options.settings.get());

const emit = (tr: Tracker, session: string, c: ContextState): void => {
  tr.sinks?.emitEphemeral(frame(session, c));
};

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
  if (window !== prior && contextLevel.rank(after) < contextLevel.rank(before)) {
    notified = contextLevel.min(notified, after);
  }
  const rose = contextLevel.rank(after) > contextLevel.rank(notified);
  notified = contextLevel.max(notified, after);
  const nudged = contextLevel.lowered(c.nudged, tokens, t, prior);
  const next = { ...c, notified, nudged };
  return { after, next, rose };
};

// A nudge sequence's compaction failed or left the session red (§ 20): a routed session's manager
// gets a waking entry, and the level counts as told.
const failure = (
  tr: Tracker,
  session: string,
  c: ContextState,
  level: 'high' | 'red',
  tokens: number,
): ContextState => {
  tr.sinks?.routeHigh?.(session, level, tokens, true);
  return { ...c, notified: contextLevel.max(c.notified, level) };
};

// A rise past what was told, for a routed session, is its manager's entry (ADR 0042 § 20).
const routed = (tr: Tracker, session: string, level: ContextLevel, tokens: number): boolean =>
  level !== 'ok' && (tr.sinks?.routeHigh?.(session, level, tokens) ?? false);

// An ordinary reading: growth re-arms first, then a rise is routed (archived sessions are levelled
// but never routed).
const ordinary = (tr: Tracker, session: string, tokens: number, window: number | null) => {
  const { sessions } = tr.options;
  const c = sessions.context(session);
  const t = thresholds(tr);
  const prior = c.window ?? (tr.modelChanged.has(session) ? null : window);
  tr.modelChanged.delete(session);
  const grown = contextRearm.grow(c, tokens, t, prior);
  const { after, next, rose } = judge(grown, tokens, window, prior, t);
  if (rose && !sessions.get(session).archived) routed(tr, session, after, tokens);
  const judged = contextRearm.spendRaised(grown, next);
  const stored: ContextState = { ...judged, tokens, held: null, level: after, window };
  sessions.setContext(session, stored);
  if (stored.level !== c.level) emit(tr, session, stored);
};

// The first reading after a successful compaction is judged only as the post-compaction size; a
// nudge sequence's compaction that leaves it red is a failure.
const afterCompaction = (tr: Tracker, session: string, tokens: number, window: number | null) => {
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
  if (tr.stillRedCheck.delete(session) && level === 'red' && !sessions.get(session).archived) {
    stored = failure(tr, session, stored, level, size);
  }
  sessions.setContext(session, stored);
  if (stored.level !== c.level) emit(tr, session, stored);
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
  sequence: boolean,
): ContextLevel => {
  const pending = tr.options.sessions.context(session).held !== null;
  if (pending) afterCompaction(tr, session, tokens, window);
  else if (sequence) inSequence(tr, session, tokens, window);
  else ordinary(tr, session, tokens, window);
  return tr.options.sessions.context(session).level;
};

// The level and every rule read the size from before the compaction until the first reading
// after it, since `postTokens` leaves out the system prompt and tools; it is only shown.
const compacted = (tr: Tracker, session: string, postTokens: number | undefined): void => {
  const { sessions } = tr.options;
  const c = sessions.context(session);
  const now = (tr.options.now ?? (() => new Date()))();
  tr.estimates.delete(session);
  sessions.setContext(session, {
    ...c,
    held: c.held ?? c.tokens,
    tokens: postTokens ?? c.held ?? c.tokens,
    compactedAt: now.toISOString(),
  });
};

// A failed compaction step is a failure unless the level, re-judged now, is ok; a successful one is
// judged at its first reading.
const sequenceEnded = (tr: Tracker, session: string, end: SequenceEnd): void => {
  const { sessions } = tr.options;
  const c = sessions.context(session);
  if (end.outcome === 'succeeded') {
    sessions.setContext(session, contextRearm.sequenceEnded(c, end.seen, null));
    if (c.held !== null) tr.stillRedCheck.add(session);
    return;
  }
  const size = c.held ?? c.tokens ?? 0;
  const next = contextRearm.sequenceEnded(c, end.seen, size);
  const level = contextLevel.of(size, thresholds(tr), c.window);
  const live = level !== 'ok' && !sessions.get(session).archived;
  sessions.setContext(session, live ? failure(tr, session, next, level, size) : next);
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
    baseline: null,
    rearm: { notified: false, nudged: false },
  };
  sessions.setContext(session, next);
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
  sessions.setContext(session, { ...c, window: null, level, notified });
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
    const next: ContextState = { ...c, level, notified: level, nudged };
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

// `flux.contextDenyTokens`, capped like the levels when the model's window is known (85% of it,
// between amber's 75% and red's 90%), so a small window still reaches its compaction.
const overDeny = (tr: Tracker, session: string): boolean => {
  const c = tr.options.sessions.context(session);
  if (c.held !== null || c.tokens === null) return false;
  const flux = tr.options.settings.get();
  const deny =
    flux.contextDenyTokens ??
    denyDefault(
      flux.contextHighTokens ?? contextLevel.defaults.high,
      flux.contextRedTokens ?? contextLevel.defaults.red,
    );
  const cap = c.window === null ? deny : Math.min(deny, Math.floor(c.window * 0.85));
  return c.tokens > cap;
};

export const createContextTracker = (options: ContextTrackerOptions): ContextTracker => {
  const tr: Tracker = {
    options,
    sinks: null,
    modelChanged: new Set<string>(),
    estimates: new Map<string, number>(),
    stillRedCheck: new Set<string>(),
  };
  return {
    ...(options.auto === undefined ? {} : { auto: options.auto }),
    connect: (sinks) => {
      tr.sinks = sinks;
    },
    reading: (session, tokens, window, sequence = false) =>
      reading(tr, session, tokens, window ?? null, sequence),
    compacted: (session, postTokens) => {
      compacted(tr, session, postTokens);
    },
    sent: (session, estimate) => {
      if (options.sessions.context(session).held !== null) tr.estimates.set(session, estimate);
    },
    nudgeDue: (session) => nudgeDue(tr, session),
    overDeny: (session) => overDeny(tr, session),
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
  };
};
