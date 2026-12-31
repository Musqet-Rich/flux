import type { SessionRow } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import type { Waiting } from './patience.ts';
import type { WaitingReport } from './wake-facts.ts';
import { waitingReports } from './waiting-reports.ts';

// The reports that would wake this manager and that it was not given yet, the oldest first.
const causes = (log: LogStore, manager: string): WaitingReport[] =>
  waitingReports(log, manager).filter(({ wakes }) => wakes);

// What this manager leaves waiting, for `Patience` to count. `other`: what waits for it beside reports.
const now = (log: LogStore, { session, state }: SessionRow, other?: string): Waiting => ({
  cause: causes(log, session)[0]?.body.id ?? other,
  turn: state?.run === 'working' ? (state.turn?.id ?? 'to come') : undefined,
});

export const waitingFor = { causes, now };
