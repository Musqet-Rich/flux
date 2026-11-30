import type { Ephemeral, FluxSettings } from '@flux/protocol';

import type { Thresholds } from './context-level.ts';
import { contextLevel } from './context-level.ts';
import type { PushMessage } from './create-notifier.ts';
import type { ContextState, SessionStore } from './create-session-store.ts';

// Context size, made visible (ADR 0042 § 20, build step 1's visibility half). A session's size is
// its latest main-agent `agent.context` reading, judged against the two thresholds into a level
// the box stores, shows and sends as a live `session.context` frame. Crossing into red from a
// reading pushes `context-red` once, since in step 1 no session has a `chain` manager to be told
// instead. `notified` records what has been done, so a restart or a long idle neither repeats
// nor loses the push. The nudge before the next write, and its held writes, come later.

export interface ContextSinks {
  emitEphemeral: (message: Ephemeral) => void;
  push: (message: PushMessage) => Promise<void>;
}

export interface ContextTracker {
  // The sinks exist only once the notifier and the transport do; until then nothing is sent.
  connect: (sinks: ContextSinks) => void;
  // One main-agent model call's prompt size, the model's window when known, and whether the turn
  // it belongs to is the operator's (their write started or may have joined it, or they answered
  // its ask).
  reading: (session: string, tokens: number, window: number | undefined, operator: boolean) => void;
  // A successful main-agent compaction; `postTokens` when the harness reports it.
  compacted: (session: string, postTokens?: number) => void;
  // A turn ended: the size to stamp on its `turn.ended`, and a frame for open devices.
  turnEnded: (session: string) => number | undefined;
  // `sessions.clear`: no size, and both levels re-armed.
  cleared: (session: string) => void;
  // The model may have changed (`sessions.restart` with another model, a `/model`): the stored
  // window no longer applies until the next reading names it.
  windowCleared: (session: string) => void;
  // A threshold changed: every session is levelled again at once, silently.
  relevelAll: () => void;
  // The agent process exited: a note for an idle push that will not come is dropped.
  exited: (session: string) => void;
  // A line for the session's idle push, once: the size of a red crossing in the turn, so the
  // idle push that replaces the red one on the lock screen (both are tagged by session) still
  // says it, and an operator at the session, who was not pushed, is told there.
  idleNote: (session: string) => string | null;
}

export interface ContextTrackerOptions {
  sessions: SessionStore;
  settings: { get: () => FluxSettings };
  now?: () => Date;
}

const thousands = (n: number): string => `${Math.round(n / 1000)}k`;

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
  notes: Map<string, string>;
  // Sessions whose stored window a `/model` or a restart onto another model dropped, until their
  // next reading: only for them is a rise the new window alone makes silent. A session that never
  // stored one (its first reading, or the first after an upgrade) is judged by the new window.
  modelChanged: Set<string>;
}

const emit = (tr: Tracker, session: string, c: ContextState, ring = false): void => {
  tr.sinks?.emitEphemeral(frame(session, c, ring));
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
  const crossed = before === 'red' && notified !== 'red';
  if (window !== prior && contextLevel.rank(after) < contextLevel.rank(before)) {
    notified = contextLevel.min(notified, after);
  }
  return { after, notified: contextLevel.max(notified, after), crossed };
};

// Pushed once, unless every notify toggle is off (nobody wants the phone told anything) or the
// operator is at the session, whose mark tells them. Either way the turn's idle push names it, if
// it is sent: it replaces the red push on the lock screen, so it must say it too.
const crossRed = (tr: Tracker, session: string, tokens: number, red: number, operator: boolean) => {
  const flux = tr.options.settings.get();
  if (flux.notifyOnIdle) tr.notes.set(session, `Context is ${thousands(tokens)} tokens (red).`);
  if (!flux.notifyOnAsk && !flux.notifyOnIdle && !flux.notifyOnDone) return false;
  if (operator) return false;
  const summary = `Context is ${thousands(tokens)} tokens, past the ${thousands(red)} red line. Compact or clear the session.`;
  void tr.sinks?.push({ session, type: 'context-red', summary });
  return true;
};

const reading = (
  tr: Tracker,
  session: string,
  tokens: number,
  window: number | null,
  operator: boolean,
): void => {
  const { sessions } = tr.options;
  const c = sessions.context(session);
  const t = thresholdsOf(tr.options.settings.get());
  const prior = c.window ?? (tr.modelChanged.has(session) ? null : window);
  tr.modelChanged.delete(session);
  const { after, notified, crossed } = judge(c, tokens, window, prior, t);
  const red = contextLevel.effective(t, prior).red;
  // Archived sessions are levelled but never pushed (ADR 0042 § 20).
  const ring =
    crossed && !sessions.get(session).archived && crossRed(tr, session, tokens, red, operator);
  const next: ContextState = { ...c, tokens, held: null, level: after, window, notified };
  sessions.setContext(session, next);
  if (ring || next.level !== c.level) emit(tr, session, next, ring);
};

// The level and every rule read the size from before the compaction until the first reading
// after it, since `postTokens` leaves out the system prompt and tools; it is only shown.
const compacted = (tr: Tracker, session: string, postTokens: number | undefined): void => {
  const { sessions } = tr.options;
  const c = sessions.context(session);
  const now = (tr.options.now ?? (() => new Date()))();
  // A note from before the compaction no longer describes the session.
  tr.notes.delete(session);
  sessions.setContext(session, {
    ...c,
    held: c.held ?? c.tokens,
    tokens: postTokens ?? c.tokens,
    compactedAt: now.toISOString(),
  });
};

const turnEnded = (tr: Tracker, session: string): number | undefined => {
  const c = tr.options.sessions.context(session);
  if (c.tokens !== null) emit(tr, session, c);
  return c.held ?? c.tokens ?? undefined;
};

const cleared = (tr: Tracker, session: string): void => {
  const { sessions } = tr.options;
  const c = sessions.context(session);
  const next: ContextState = { ...c, tokens: null, held: null, level: 'ok', notified: 'ok' };
  sessions.setContext(session, next);
  tr.notes.delete(session);
  emit(tr, session, next);
};

const windowCleared = (tr: Tracker, session: string): void => {
  const { sessions } = tr.options;
  const c = sessions.context(session);
  const t = thresholdsOf(tr.options.settings.get());
  const level = contextLevel.of(c.held ?? c.tokens, t, null);
  const notified = contextLevel.min(c.notified, level);
  sessions.setContext(session, { ...c, window: null, level, notified });
  tr.modelChanged.add(session);
  if (level !== c.level) emit(tr, session, { ...c, level });
};

// Archived sessions and those whose worktree is gone included: all silently, and the mark is
// sent for every session with a size, so a second device follows the change.
const relevelAll = (tr: Tracker): void => {
  const { sessions } = tr.options;
  const t = thresholdsOf(tr.options.settings.get());
  for (const { session } of sessions.list()) {
    const c = sessions.context(session);
    const level = contextLevel.of(c.held ?? c.tokens, t, c.window);
    const next: ContextState = { ...c, level, notified: level };
    sessions.setContext(session, next);
    if (c.tokens !== null) emit(tr, session, next);
  }
};

export const createContextTracker = (options: ContextTrackerOptions): ContextTracker => {
  const tr: Tracker = { options, sinks: null, notes: new Map(), modelChanged: new Set() };
  return {
    connect: (sinks) => {
      tr.sinks = sinks;
    },
    reading: (session, tokens, window, operator) => {
      reading(tr, session, tokens, window ?? null, operator);
    },
    compacted: (session, postTokens) => {
      compacted(tr, session, postTokens);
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
    exited: (session) => {
      tr.notes.delete(session);
    },
    idleNote: (session) => {
      const note = tr.notes.get(session) ?? null;
      tr.notes.delete(session);
      return note;
    },
  };
};
