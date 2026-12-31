import type { LogStore } from '../log/log-store.ts';
import type { Notes } from '../notes/open-notes.ts';
import { handoverPapers } from './handover-papers.ts';
import { type HandoverTeam, handoverTeam } from './handover-team.ts';
import { oldReports } from './old-reports.ts';
import { oneLook } from './one-look.ts';
import { quoteRule } from './quote-rule.ts';
import { reportsUnder } from './reports-under.ts';
import { team } from './team.ts';

// In characters, as much as a wake may have. `least`: what it gets if a wake in the same message takes
// nearly all of that. `notes`: at most so much of them, and never more than half.
const room = { all: 40_000, least: 12_000, notes: 20_000, team: 4000 };

export interface HandoverAsked {
  readonly log: LogStore;
  readonly notes: Pick<Notes, 'path'>;
  readonly box: string;
  readonly now: number;
  readonly session: string;
  // The agent knows nothing of its role yet, or nothing any more.
  readonly isAnew: boolean;
  // It had a card once, or its context was cleared, so it is not at its very beginning.
  readonly hasBegun: boolean;
  // What a wake in the same message says, or what an order takes along.
  readonly beside?: string | undefined;
  // The reports that this says already, so they are not said twice.
  readonly brought?: readonly string[];
}

export type Handover = HandoverTeam;

// What a manager gets in front of its next message if it begins anew, or if there are reports that only a
// Director before it was given: the notes, its team as it stands, and the reports, which its item is to
// name (6-director, 3.1). Nothing if there is nothing to tell. One function for a new Director and for
// every manager whose context was cleared or whose history is gone (4-session-life, 3.10).
export const handover = (asked: HandoverAsked): Handover | undefined => {
  const { box, now, session, isAnew, hasBegun, beside, brought = [] } = asked;
  const log = oneLook(asked.log);
  const manager = team.row(log, session);
  const role = manager && team.roleOf(log, manager);
  if (!manager || (role !== 'director' && role !== 'lead')) return undefined;
  if (!isAnew && oldReports(log, session).size === 0) return undefined;
  const isDirector = role === 'director';
  const papers = handoverPapers({ ...asked, isDirector });
  // One that begins its work has nothing to go on with, but for a Director that has Leads already.
  const hasTeam = isDirector && reportsUnder(log, session).length > 0;
  if (!hasBegun && !hasTeam && papers.areNone) return undefined;
  const all = Math.max(room.least, room.all - (beside ?? '').length);
  const front = [
    quoteRule,
    ...papers.words(Math.min(room.notes, all / 2)),
    'Your team now, as `flux_read` shows it:',
  ].join('\n\n');
  const left = Math.max(room.team, all - front.length);
  const isAlone = beside === undefined;
  const { text, reports } = handoverTeam({ log, box, now, manager, room: left, isAlone, brought });
  return { text: `${front}\n\n${text}`, reports };
};
