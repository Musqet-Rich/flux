import type { SessionRow } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import type { NewReports } from './new-reports.ts';

// Who reads about its team, and when.
export interface Reader {
  readonly log: LogStore;
  readonly box: string;
  readonly manager: SessionRow;
  readonly now: number;
  // The reports that it was not given, and has not read in this turn either.
  readonly news: NewReports;
  // Whether what is shown counts as given once the turn is over.
  readonly counts: boolean;
  // Of one that begins anew: a question that waits for an answer is shown as well, and first, though it
  // was given before. These are not, as they come with something else.
  readonly elsewhere?: ReadonlySet<string>;
}

export interface TeamAnswer {
  readonly text: string;
  // The reports in it that count as given once the turn is over.
  readonly shown: readonly string[];
}
