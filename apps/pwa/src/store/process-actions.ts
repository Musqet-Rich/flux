import { ClientError } from '../client/client-error.ts';
import { boxLink } from './box-link.ts';
import type { StoreInternals } from './store-state.ts';

// The session panel's Processes tab (ADR 0063 § 14, protocol.md § 7 `process.*`): the processes
// a session's agent started, as the box's registry last sampled them. The `process` ephemeral
// restates the list whole while anything runs (box-link.ts keeps it in `state.processes`); it is
// live only, so the tab reads the list once when it opens and again after each reconnect.

export interface ProcessActions {
  // Reads `process.list` into `state.processes[session]`. Never surfaces an error: a daemon
  // without the method answers `not_found`, which sets `none` (the tab says the box keeps no
  // list), unless the session is not one the list knows (deleted), which has none; any other
  // failure keeps the list already shown.
  refreshProcesses: (session: string) => Promise<void>;
  // Stops one process (`process.stop`): resolves once it is gone or force-killed, its row then
  // dropped here, since the box's next `process` frame may be seconds off. A failure goes to
  // `state.error` like other actions.
  stopProcess: (session: string, pid: number) => Promise<boolean>;
}

const read = async (i: StoreInternals, session: string): Promise<void> => {
  const link = i.link;
  try {
    const { processes } = await boxLink.call(i, 'process.list', { session });
    if (i.link === link) i.state.processes[session] = processes;
  } catch (error) {
    if (i.link !== link) return;
    if (!(error instanceof ClientError) || error.code !== 'not_found') return;
    // A current box refuses a session it does not know the same way: one gone has no processes.
    const known = i.state.sessions.some((s) => s.session === session);
    i.state.processes[session] = known ? 'none' : [];
  }
};

const stop = async (i: StoreInternals, session: string, pid: number): Promise<void> => {
  const link = i.link;
  await boxLink.call(i, 'process.stop', { session, pid });
  const list = i.state.processes[session];
  if (i.link !== link || !Array.isArray(list)) return;
  i.state.processes[session] = list.filter((p) => p.pid !== pid);
};

export const processActions = (i: StoreInternals): ProcessActions => ({
  refreshProcesses: (session) => read(i, session),
  stopProcess: (session, pid) => boxLink.attempt(i, () => stop(i, session, pid)),
});
