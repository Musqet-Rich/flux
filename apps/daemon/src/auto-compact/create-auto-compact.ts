import type { FluxSettings } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { chainGate } from '../chain-gate.ts';
import { contextLevel } from '../context-level.ts';
import type { SessionStore } from '../create-session-store.ts';
import type { AutoCompactState, Ran } from './auto-compact-rules.ts';
import { autoCompactRules } from './auto-compact-rules.ts';

// A `chain` manager's auto-compact (ADR 0042 § 12) over its `auto_compact` row, kept across a
// restart. Only a `chain` manager, with the chain gate open, counts; of those only one on Claude
// (the harness with `/compact`) is governed, and only while auto-compact is on for it. For every
// other session each call does nothing, so with the gate closed nothing here acts. The nudge
// sequence (create-context-sequence.ts) runs the compaction, and the tracker
// (create-context-tracker.ts) reports each compaction's size.

export interface AutoCompact {
  // The chain-gate override, as the router's; until connected the gate's own value holds.
  connect: (sinks: { chainGate?: boolean }) => void;
  // A `chain` manager, with the gate open: never nudged (§ 20).
  chain: (session: string) => boolean;
  // Auto-compact is on for the session: a `chain` manager on Claude, not switched off.
  governs: (session: string) => boolean;
  // Its red crossing is held back, since its due compaction will run first: governed, with a
  // trigger below red (a failure's uncapped trigger may sit above it).
  quiet: (session: string) => boolean;
  // A turn other than a `self` one ended; true when the compaction is due now.
  turnEnded: (session: string) => boolean;
  // Due, and no compaction's first reading is still pending.
  due: (session: string) => boolean;
  // Whether the daemon may send the due compaction now, rather than before the manager's next
  // turn-starting write. False while its breaker is tripped (§ 11) or § 12's deliveries pause is
  // set, and after an errored attempt, which is retried at the next paced delivery (§ 12), never
  // as the next turn ends, such as the held writes' turn; S2-14's operator holds plug in here
  // too. Delivery (S2-12) deliberately stays out of
  // it: a wake is sent only to an idle manager with nothing unconsumed, and a wake that finds the
  // compaction due is held while it runs first (§ 20's hold-and-compact), so the compaction always
  // goes first (§ 7).
  sendable: (session: string) => boolean;
  // A compaction step the daemon ran ended: its own (`auto`) or a manager's `/compact`. Returns
  // what it counts as: a third errored auto-compaction in a row is failed; a manager's errored
  // `/compact` counts for nothing here.
  ran: (session: string, outcome: Ran, auto: boolean) => Ran;
  // Any successful compaction's size, at the first reading after it.
  landed: (session: string, post: number) => void;
  // `sessions.clear`: back to the 100k trigger.
  cleared: (session: string) => void;
}

interface Options {
  db: DatabaseSync;
  sessions: SessionStore;
  settings: { get: () => FluxSettings };
}

const int = (v: unknown): number | null => (typeof v === 'number' ? v : null);

const stateOf = (row: Record<string, unknown> | undefined): AutoCompactState =>
  row === undefined
    ? autoCompactRules.fresh
    : {
        trigger: int(row['trigger_tokens']),
        uncapped: row['uncapped'] === 1,
        post: int(row['post_tokens']),
        due: row['due'] === 1,
        errors: int(row['errors']) ?? 0,
      };

// The rows, and what every call reads: the red line in force (capped by the model's window when
// known), and whether the session is a `chain` manager with the gate open.
const parts = ({ db, sessions, settings }: Options) => {
  const read = db.prepare('SELECT * FROM auto_compact WHERE session = ?');
  const write = db.prepare(
    `INSERT OR REPLACE INTO auto_compact (session, trigger_tokens, uncapped, post_tokens, due, errors)
      VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const forget = db.prepare('DELETE FROM auto_compact WHERE session = ?');
  const paused = db.prepare(
    `SELECT 1 FROM sessions WHERE session = ?
      AND (breaker IS NOT NULL OR EXISTS (SELECT 1 FROM deliveries_paused))`,
  );
  const gate: { chainGate?: boolean } = {};
  return {
    gate,
    get: (session: string): AutoCompactState => stateOf(read.get(session)),
    set: (session: string, s: AutoCompactState): void => {
      write.run(session, s.trigger, s.uncapped ? 1 : 0, s.post, s.due ? 1 : 0, s.errors);
    },
    forget: (session: string): void => {
      forget.run(session);
    },
    paused: (session: string): boolean => paused.get(session) !== undefined,
    red: (session: string): number => {
      const flux = settings.get();
      const t = {
        high: flux.contextHighTokens ?? contextLevel.defaults.high,
        red: flux.contextRedTokens ?? contextLevel.defaults.red,
      };
      return contextLevel.effective(t, sessions.context(session).window).red;
    },
    chain: (session: string): boolean =>
      chainGate.open(gate) && sessions.get(session).chain === true,
  };
};

// A failure moves the trigger, and is logged.
const failedLine = (session: string, s: AutoCompactState): void => {
  const next = Math.round((s.trigger ?? 0) / 1000);
  console.error(
    `flux daemon: session ${session}: compaction failed; auto-compact next at ${next}k`,
  );
};

export const createAutoCompact = (options: Options): AutoCompact => {
  const { sessions } = options;
  const { gate, get, set, forget, red, chain, paused } = parts(options);
  const manager = (session: string): boolean =>
    chain(session) && sessions.get(session).harness === 'claude';
  const governs = (session: string): boolean =>
    manager(session) && !autoCompactRules.off(get(session), red(session));
  return {
    connect: (sinks) => {
      if (sinks.chainGate !== undefined) gate.chainGate = sinks.chainGate;
    },
    chain,
    governs,
    quiet: (session) =>
      governs(session) && autoCompactRules.trigger(get(session), red(session)) < red(session),
    turnEnded: (session) => {
      const c = sessions.context(session);
      if (!governs(session) || c.held !== null || c.tokens === null) return false;
      const next = autoCompactRules.turnEnded(get(session), c.tokens, red(session));
      set(session, next);
      return next.due;
    },
    due: (session) =>
      governs(session) && get(session).due && sessions.context(session).held === null,
    sendable: (session) => !paused(session) && get(session).errors === 0,
    ran: (session, outcome, auto) => {
      if (!manager(session) || (!auto && outcome === 'errored')) return outcome;
      const c = sessions.context(session);
      const ended = autoCompactRules.ran(get(session), outcome, c.held ?? c.tokens ?? 0);
      set(session, ended.next);
      if (ended.outcome === 'failed') failedLine(session, ended.next);
      return ended.outcome;
    },
    landed: (session, post) => {
      if (manager(session)) set(session, autoCompactRules.landed(post));
    },
    cleared: forget,
  };
};
