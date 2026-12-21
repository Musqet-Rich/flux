import type { SessionStore } from '../create-session-store.ts';
import { fluxMcpEntry } from '../flux-mcp-entry.ts';
import type { ProcessRegistry } from './create-process-registry.ts';
import { createProcessRegistry } from './create-process-registry.ts';
import { psTable } from './ps-table.ts';

// The registry on the real process table, owned by this daemon: the live sessions are the ones
// not archived, and a stopped process gets the agents' close grace (close-child.ts's 1.5 s
// unless the daemon sets another).
export const openProcessRegistry = (
  sessions: Pick<SessionStore, 'list'>,
  graceMs = 1500,
): ProcessRegistry =>
  createProcessRegistry({
    sample: () => psTable.sample(),
    listing: psTable.listing,
    sessions: () =>
      sessions
        .list()
        .filter((s) => s.archived !== true)
        .map((s) => s.session),
    daemonPid: process.pid,
    fluxEntry: fluxMcpEntry(),
    graceMs,
  });
