import type { SettingsStore } from './create-settings-store.ts';

// Whether each session's live agent has `flux_ask` (the operator's ask-tool switch, protocol.md
// § 7). Decided at every spawn, respawn and resume, and remembered per session: an agent's tool
// list is fixed when its process starts, so a running agent keeps what it was spawned with
// whatever the switch says now. The control handler therefore judges a `flux_ask` call against
// this spawn-time answer, not the current setting, so turning the switch off never refuses an
// agent that was legitimately given the tool. In memory only: a daemon restart respawns every
// agent, which decides afresh.

export interface AskToolSpawns {
  // Called at each spawn: whether this agent gets flux_ask (the switch on, and not a `chain`
  // manager, which never has it, ADR 0042 § 3).
  spawned: (session: string, chain: boolean) => boolean;
  // Whether the session's agent was last spawned without flux_ask.
  withheld: (session: string) => boolean;
}

export const createAskToolSpawns = (settings: Pick<SettingsStore, 'getAskTool'>): AskToolSpawns => {
  const without = new Set<string>();
  return {
    spawned: (session, chain) => {
      const ask = settings.getAskTool() && !chain;
      if (ask) without.delete(session);
      else without.add(session);
      return ask;
    },
    withheld: (session) => without.has(session),
  };
};
