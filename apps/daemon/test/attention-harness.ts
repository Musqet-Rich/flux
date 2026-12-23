import type { Ephemeral, EventPayloads, SessionState, SessionSummary } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import type { Attention } from '../src/attention/create-attention.ts';
import { createAttention } from '../src/attention/create-attention.ts';
import type { SessionStore } from '../src/create-session-store.ts';
import { createEventLog } from '../src/create-event-log.ts';
import { createSessionStore } from '../src/create-session-store.ts';
import { openDatabase } from '../src/open-database.ts';
import type { InboxStore } from '../src/routing/create-inbox-store.ts';
import { createInboxStore } from '../src/routing/create-inbox-store.ts';

// The attention tracker over a real database and log: a `chain` Director `m`, its child `c`,
// and a flat session `p`. Each append goes through the tracker as the daemon's emitter would.

const seeded = [
  { session: 'm', chain: true },
  { session: 'c', parent: 'm' },
  { session: 'p' },
] as const;

export interface AttentionHarness {
  db: DatabaseSync;
  sessions: SessionStore;
  inbox: InboxStore;
  attention: Attention;
  frames: Ephemeral[];
  append: <T extends keyof EventPayloads>(
    session: string,
    type: T,
    payload: EventPayloads[T],
    // The subagent it came from, if any.
    parent?: string,
  ) => number;
  // Sets the row's state and logs it, as the supervisor does.
  state: (session: string, state: SessionState) => void;
  summary: (session: string) => SessionSummary;
  chips: () => Record<string, string | undefined>;
  // The § 6 counters with any rows, by counter.
  counts: () => Record<string, { manager: string; child: string }[]>;
}

const seed = (sessions: SessionStore): void => {
  for (const s of seeded) {
    sessions.create({
      title: s.session,
      repo: '/repos/app',
      worktree: `/w/${s.session}`,
      branch: `flux/${s.session}`,
      base: 'abc',
      harness: 'claude',
      ...s,
      ...('chain' in s ? { manager: true } : {}),
    });
  }
};

export const attentionHarness = (gate = true): AttentionHarness => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const live = { attention: (): boolean => false };
  const sessions = createSessionStore({
    db,
    lastSeq: log.lastSeq,
    attentionLive: () => live.attention(),
  });
  seed(sessions);
  const attention = createAttention({ db, sessions });
  live.attention = attention.live;
  const frames: Ephemeral[] = [];
  attention.connect({
    emitEphemeral: (f) => {
      frames.push(f);
    },
    chainGate: gate,
  });
  const append: AttentionHarness['append'] = (session, type, payload, parent) => {
    const draft = { type, payload, ...(parent === undefined ? {} : { parent }) };
    const event = log.append(session, draft as Parameters<typeof log.append>[1]);
    attention.observe(event);
    return event.seq;
  };
  const state = (session: string, next: SessionState): void => {
    sessions.setState(session, next);
    append(session, 'session.state', { state: next });
  };
  // As a device lists it: what a turn kept in memory written first.
  const summary = (session: string): SessionSummary => {
    attention.flush();
    return sessions.list().find((s) => s.session === session) ?? sessions.get(session);
  };
  const chips = (): Record<string, string | undefined> =>
    Object.fromEntries(sessions.list().map((s) => [s.session, s.attention]));
  const counts = (): Record<string, { manager: string; child: string }[]> =>
    Object.fromEntries(
      ['unparseable', 'digest_acted']
        .map((c) => [c, attention.counts.rows(c)] as const)
        .filter(([, rows]) => rows.length > 0),
    );
  const inbox = createInboxStore(db, () => new Date());
  return { db, sessions, inbox, attention, frames, append, state, summary, chips, counts };
};
