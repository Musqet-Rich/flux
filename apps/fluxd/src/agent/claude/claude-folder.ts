import { homedir } from 'node:os';
import { join } from 'node:path';

import type { HistoryPlace } from '../agent.ts';

// Where Claude keeps its sign-in, the person's settings and its histories. The one place that
// says so, because a history looked for in another folder than it is written to is never found.
export const claudeFolder = ({
  accountFolder,
  env,
}: Pick<HistoryPlace, 'accountFolder' | 'env'>): string =>
  accountFolder ?? join(env['HOME'] ?? homedir(), '.claude');
