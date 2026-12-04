import type { FluxSettings } from '@flux/protocol';
import type { DatabaseSync } from 'node:sqlite';

import { contextLevel } from '../context-level.ts';
import type { SessionStore } from '../create-session-store.ts';
import type { AutoCompactState, Ran } from './auto-compact-rules.ts';
import { autoCompactRules } from './auto-compact-rules.ts';

// A `chain` manager's auto-compact (ADR 0042 § 12) over its `auto_compact` row, kept across a
// restart. Only a `chain` manager on Claude (the harness with `/compact`) is governed, and only
// while auto-compact is on for it; for every other session each call does nothing, so with the
// chain gate closed nothing here acts. The nudge sequence (create-context-sequence.ts) runs the
// compaction, and the tracker (create-context-tracker.ts) reports each compaction's size.

export interface AutoCompact {
  // § 12 governs the session's context: no nudge, and no red push while its compaction can fix it.
  governs: (session: string) => boolean;
  // A turn other than a `self` one ended; true when the compaction is due now.
  turnEnded: (session: string) => boolean;
  // Due, and no compaction's first reading is still pending.
  due: (session: string) => boolean;
  // Whether the daemon may send the due compaction now, rather than before the manager's next
  // turn-starting write. The check S2-12's pacing and in-flight wakes, S2-14's operator holds,
  // S2-16's breaker and S2-17's deliveries pause plug into; none exists yet, so always true.
  sendable: (session: string) => boolean;
  // The daemon's compaction ended; returns what it counts as (a third errored one is failed).
  ran: (session: string, outcome: Ran) => Ran;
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
// known), and whether the session is a `chain` manager on Claude.
const parts = ({ db, sessions, settings }: Options) => {
  const read = db.prepare('SELECT * FROM auto_compact WHERE session = ?');
  const write = db.prepare(
    `INSERT OR REPLACE INTO auto_compact (session, trigger_tokens, uncapped, post_tokens, due, errors)
      VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const forget = db.prepare('DELETE FROM auto_compact WHERE session = ?');
  return {
    get: (session: string): AutoCompactState => stateOf(read.get(session)),
    set: (session: string, s: AutoCompactState): void => {
      write.run(session, s.trigger, s.uncapped ? 1 : 0, s.post, s.due ? 1 : 0, s.errors);
    },
    forget: (session: string): void => {
      forget.run(session);
    },
    red: (session: string): number => {
      const flux = settings.get();
      const t = {
        high: flux.contextHighTokens ?? contextLevel.defaults.high,
        red: flux.contextRedTokens ?? contextLevel.defaults.red,
      };
      return contextLevel.effective(t, sessions.context(session).window).red;
    },
    manager: (session: string): boolean => {
      const record = sessions.get(session);
      return record.chain === true && record.harness === 'claude';
    },
  };
};

export const createAutoCompact = (options: Options): AutoCompact => {
  const { sessions } = options;
  const { get, set, forget, red, manager } = parts(options);
  const governs = (session: string): boolean =>
    manager(session) && !autoCompactRules.off(get(session), red(session));
  return {
    governs,
    turnEnded: (session) => {
      const c = sessions.context(session);
      if (!governs(session) || c.held !== null || c.tokens === null) return false;
      const next = autoCompactRules.turnEnded(get(session), c.tokens, red(session));
      set(session, next);
      return next.due;
    },
    due: (session) =>
      governs(session) && get(session).due && sessions.context(session).held === null,
    sendable: () => true,
    ran: (session, outcome) => {
      if (!manager(session)) return outcome;
      const c = sessions.context(session);
      const ended = autoCompactRules.ran(get(session), outcome, c.held ?? c.tokens ?? 0);
      set(session, ended.next);
      if (ended.outcome === 'failed') {
        const next = Math.round((ended.next.trigger ?? 0) / 1000);
        console.error(`flux daemon: session ${session}: auto-compact failed; next at ${next}k`);
      }
      return ended.outcome;
    },
    landed: (session, post) => {
      if (manager(session)) set(session, autoCompactRules.landed(post));
    },
    cleared: forget,
  };
};
