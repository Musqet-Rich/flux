import type { SessionSummary } from '@flux/protocol';

import { operatorPrompt } from './operator-prompt.ts';

// Which sessions' latest agent was spawned with ADR 0049's "your reply is the status" line
// (operator-prompt.ts), so that a session placed under a live manager while it runs is told the
// line no longer holds (#226). A system prompt is fixed when the process starts: without this, an
// adopted session keeps the line until it respawns, and may skip the flux_notify its manager now
// waits on. Decided at every spawn, respawn and resume, as the ask-tool record is
// (create-ask-tool-spawns.ts); keyed by session and in memory only, since a daemon restart
// respawns every agent with its current place. The record lives only as long as the agent it
// describes: it goes when that agent exits (a crash, an interrupt that ends the process, a close)
// or its spawn throws, so a session with no agent running is never told, nor revived by the note.

interface Sessions {
  list: () => SessionSummary[];
}

export interface ReplySpawns {
  // Called at each spawn: records whether this agent gets the line. The function it returns is
  // called when that agent exits; a later spawn's record is left alone.
  spawned: (sessions: Sessions, session: string) => () => void;
  // The sessions spawned with the line that now have a live parent, each named once: their
  // record goes, so a later tree change does not tell them again.
  lapsed: (sessions: Sessions) => string[];
  // The session's agent is gone (closed, archived, restarted); its record goes with it.
  forget: (session: string) => void;
}

export const createReplySpawns = (): ReplySpawns => {
  // Each recorded agent's own token, so an old agent's exit never clears a newer one's record.
  const withLine = new Map<string, symbol>();
  return {
    spawned: (sessions, session) => {
      const token = Symbol(session);
      if (operatorPrompt(sessions, session) === undefined) withLine.delete(session);
      else withLine.set(session, token);
      return () => {
        if (withLine.get(session) === token) withLine.delete(session);
      };
    },
    lapsed: (sessions) => {
      if (withLine.size === 0) return [];
      // One read of the store for every recorded session.
      const rows = sessions.list();
      const once = { list: () => rows };
      const lapsed = [...withLine.keys()].filter((s) => operatorPrompt(once, s) === undefined);
      for (const session of lapsed) withLine.delete(session);
      return lapsed;
    },
    forget: (session) => {
      withLine.delete(session);
    },
  };
};
