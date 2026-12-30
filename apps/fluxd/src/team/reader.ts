import type { SessionRow } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import type { NamedReports } from './reports-of.ts';

// Who reads about its team, and when.
export interface Reader {
  readonly log: LogStore;
  readonly box: string;
  readonly manager: SessionRow;
  readonly now: number;
  // The reports that it was given, or has read in this turn: it need not get those again.
  readonly named: NamedReports;
  // Whether what is shown counts as given once the turn is over.
  readonly counts: boolean;
}

export interface TeamAnswer {
  readonly text: string;
  // The reports in it that count as given once the turn is over.
  readonly shown: readonly string[];
}
