import type { SessionParts } from '../src/session/session-parts.ts';
import type { Known } from '../src/team/manager-stands.ts';
import { managerWaits } from '../src/team/manager-waits.ts';
import { Patience } from '../src/team/patience.ts';
import { TeamWakes } from '../src/team/team-wakes.ts';
import { teamsIn } from '../src/team/teams-in.ts';
import { wakeOf } from '../src/team/wake-of.ts';
import type { WhichWake } from '../src/team/which-wake.ts';

type Parts = Pick<Known, 'log' | 'attachments'> & Pick<SessionParts, 'box' | 'now'>;

export interface SameWakes {
  // Where the answer that is kept of a manager was not the one that it gets if it is asked anew.
  readonly differs: readonly string[];
  // As fluxd does once the computer wakes from a sleep.
  readonly started: () => void;
  // As fluxd does every few seconds.
  readonly beat: () => void;
  readonly end: () => void;
}

// Without the text, which says how long ago something was.
const said = (what: WhichWake): string => {
  if (what.do !== 'wake') return JSON.stringify(what);
  const { reports, orders, stuck } = what.holds;
  return JSON.stringify({ do: what.do, reports, orders, stuck });
};

// What `TeamWakes` keeps of each manager in this log, beside a full look at every one of them, after each write
// and each beat. A manager that is wrongly not looked at again is not woken. Between two beats it may know a
// little less, but never when one is to be woken at once.
export const sameWakes = ({ log, attachments, box, now }: Parts): SameWakes => {
  const patience = new Patience();
  const parts = { log, attachments, box, now, patience };
  const differs: string[] = [];
  const compare = (what: string, one: string, kept: string, anew: string): void => {
    if (kept !== anew) differs.push(`after ${what} ${one}: kept ${kept}, anew ${anew}`);
  };
  const managers = (): readonly string[] => teamsIn(log).managers;
  const watched: Pick<Patience, 'started' | 'beat' | 'stuckSince'> = {
    started: () => {
      patience.started();
    },
    stuckSince: (...asked) => patience.stuckSince(...asked),
    beat: (all, at) => {
      for (const one of managers()) {
        const anew = managerWaits.ours(parts, one);
        compare('a beat', one, JSON.stringify(all.get(one)), JSON.stringify(anew));
      }
      return patience.beat(all, at);
    },
  };
  const wakes = new TeamWakes({ ...parts, patience: watched });
  const look = (what: string, isBeat = true): void => {
    for (const one of managers()) {
      const [kept, anew] = [wakes.of(one), wakeOf.now(parts, one, now())];
      const matters = isBeat || kept.do === 'wake' || anew.do === 'wake';
      if (matters) compare(what, one, said(kept), said(anew));
    }
  };
  const started = (): void => {
    wakes.started();
    look('the start');
  };
  started();
  const end = log.watch((change) => {
    wakes.changed(change);
    look([...change.kinds].join('+'), false);
  });
  return {
    differs,
    end,
    started,
    beat: () => {
      wakes.beat();
      look('a beat');
    },
  };
};
