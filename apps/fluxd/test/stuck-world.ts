import { onTestFinished } from 'vitest';

import { Patience } from '../src/team/patience.ts';
import { TeamWakes } from '../src/team/team-wakes.ts';
import { BOX } from './box-log.ts';
import { type WakeWorld, wakeWorld } from './wake-world.ts';

const step = 5000;
const minute = 60_000;

export interface StuckWorld extends WakeWorld {
  readonly boss: string;
  readonly lead: string;
  readonly builder: string;
  readonly team: TeamWakes;
  // So many minutes go by, with fluxd running.
  readonly run: (minutes: number) => void;
  // The computer sleeps for so long.
  readonly sleep: (minutes: number) => void;
  // fluxd is started anew, and knows only what is in its log.
  readonly again: () => TeamWakes;
}

// A Director, a Lead and its Builder, all at rest, in a log with a clock of its own that a running box
// looks at every few seconds.
export const stuckWorld = async (): Promise<StuckWorld> => {
  const world = await wakeWorld();
  const { log, now, add, direct, state, pass } = world;
  const attachments = { path: (): undefined => undefined };
  const started = (patience = world.patience): TeamWakes => {
    const team = new TeamWakes({ box: BOX, log, now, attachments, patience });
    onTestFinished(
      log.watch((change) => {
        team.changed(change);
      }),
    );
    team.started();
    return team;
  };
  const boss = add('boss');
  direct(boss);
  const lead = add('lead', 'director');
  const builder = add('builder', lead);
  for (const one of [boss, lead, builder]) state(one);
  const team = started();
  const running = [team];
  return {
    ...world,
    boss,
    lead,
    builder,
    team,
    run: (minutes) => {
      for (let at = 0; at < minutes * minute; at += step) {
        pass(step);
        running[0]?.beat();
      }
    },
    sleep: (minutes) => {
      pass(minutes * minute);
      running[0]?.started();
    },
    again: () => {
      running[0] = started(new Patience());
      return running[0];
    },
  };
};
