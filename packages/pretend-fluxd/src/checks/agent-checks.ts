import { compactChecks } from './compact-checks.ts';
import { fileChecks } from './file-checks.ts';
import { queueChecks } from './queue-checks.ts';
import type { SharedCheck } from './shared-check.ts';
import { steerChecks } from './steer-checks.ts';
import { turnChecks } from './turn-checks.ts';

// Those about what an agent does with what it is told.
export const agentChecks: readonly SharedCheck[] = [
  ...turnChecks,
  ...queueChecks,
  ...steerChecks,
  ...compactChecks,
  ...fileChecks,
];
