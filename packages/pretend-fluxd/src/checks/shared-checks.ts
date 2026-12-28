import { agentChecks } from './agent-checks.ts';
import { commandChecks } from './command-checks.ts';
import { detailChecks } from './detail-checks.ts';
import { lineChecks } from './line-checks.ts';
import { listChecks } from './list-checks.ts';
import { liveChecks } from './live-checks.ts';
import { pageChecks } from './page-checks.ts';
import type { SharedCheck } from './shared-check.ts';
import { sleepChecks } from './sleep-checks.ts';
import { valueChecks } from './value-checks.ts';

// What the design promises an app, frames in and frames out. The same list runs against the pretend
// fluxd and against the real one (2-messages-versions, 2.3). It needs no test framework.
export const sharedChecks: readonly SharedCheck[] = [
  ...lineChecks,
  ...listChecks,
  ...valueChecks,
  ...commandChecks,
  ...pageChecks,
  ...agentChecks,
  ...sleepChecks,
  ...liveChecks,
  ...detailChecks,
];
