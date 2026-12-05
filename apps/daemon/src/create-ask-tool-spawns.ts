import type { SettingsStore } from './create-settings-store.ts';

// Whether each session's latest agent was spawned with the operator's ask-tool switch off
// (protocol.md § 7, ADR 0050). Decided at every spawn, respawn and resume: an agent's tool list is
// fixed when its process starts, so a running agent keeps what it was spawned with whatever the
// switch says now, and the control handler judges a stray `flux_ask` by this record rather than
// the current setting. It is keyed by session, so the latest spawn's answer stands for the
// session: an older agent still closing beside a fresh one is judged by the fresh one's. Only
// the switch is recorded; a `chain` manager never has flux_ask whatever the switch (ADR 0042 § 3),
// and the control handler refuses it on the session's current `chain` flag (a chain change
// restarts the agent anyway, so the two agree). In memory only: a
// daemon restart respawns every agent, which decides afresh.

export interface AskToolSpawns {
  // Called at each spawn: whether this agent gets flux_ask (the switch on, and not a `chain`
  // manager).
  spawned: (session: string, chain: boolean) => boolean;
  // Whether the session's latest agent was spawned with the switch off.
  withheld: (session: string) => boolean;
  // The session's agent is gone (closed, archived, restarted); its record goes with it.
  forget: (session: string) => void;
}

export const createAskToolSpawns = (settings: Pick<SettingsStore, 'getAskTool'>): AskToolSpawns => {
  const switchedOff = new Set<string>();
  return {
    spawned: (session, chain) => {
      const on = settings.getAskTool();
      if (on) switchedOff.delete(session);
      else switchedOff.add(session);
      return on && !chain;
    },
    withheld: (session) => switchedOff.has(session),
    forget: (session) => {
      switchedOff.delete(session);
    },
  };
};
