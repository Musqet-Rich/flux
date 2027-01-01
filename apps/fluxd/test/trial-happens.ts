import { trialBusy } from './trial-busy.ts';
import { trialChains } from './trial-chains.ts';
import { trialLimits } from './trial-limits.ts';
import { trialMoves } from './trial-moves.ts';
import { trialNotes } from './trial-notes.ts';
import { trialOrders } from './trial-orders.ts';
import { trialPlaces } from './trial-places.ts';
import type { TrialRun } from './trial-run.ts';
import { trialUpdates } from './trial-updates.ts';

const second = 1000;
const { managers, membersOf, wokenNow, kill, stop, limitForAll, leaveWork, direct, orderLate } =
  trialMoves;

type Do = (run: TrialRun) => Promise<void> | void;

const write: Do = ({ dice, team, box, steps }) => {
  const one = dice.pick(team.all);
  const mode = dice.pick(['queue', 'steer'] as const);
  steps.push(`${mode} to ${one}: ${box().send(one, 'word', mode)}`);
};

const sleep: Do = ({ dice, steps, sleep: away, count }) => {
  const minutes = dice.pick([5, 31, 90, 9 * 60, 26 * 60]);
  steps.push(`the computer sleeps for ${String(minutes)} minutes`);
  const found = away(minutes * 60 * second) ? 1 : 0;
  count('a sleep', { tried: 1, accepted: found, worked: found });
};

// How often each comes, in so many of all.
const all: readonly (readonly [number, Do])[] = [
  [40, () => {}],
  [30, write],
  [
    5,
    async (run) => {
      await stop(run, wokenNow(run)[0] ?? run.dice.pick(run.team.all));
    },
  ],
  // Its members go on, and what they report may not wake it.
  [
    3,
    async (run) => {
      const { dice, dying, box } = run;
      const manager = dice.pick(managers(run));
      await stop(run, manager);
      for (const member of membersOf(run, manager)) {
        if (!dying.isDead()) box().send(member, 'go on');
      }
    },
  ],
  [
    5,
    ({ dice, team, box, steps }) => {
      const one = dice.pick(team.all);
      const isClear = dice.below(2) === 0;
      steps.push(`${isClear ? 'session.clear' : 'session.compact'} ${one}`);
      if (isClear) box().command('session.clear', {}, { to: one });
      else box().command('session.compact', { wanted: true }, { to: one });
    },
  ],
  // An order of a manager that comes to nothing.
  [
    4,
    (run) => {
      orderLate(run);
    },
  ],
  [
    3,
    (run) => {
      direct(run, true);
    },
  ],
  [
    6,
    (run) => {
      kill(run, 12);
    },
  ],
  // Right when wakes are given.
  [
    3,
    (run) => {
      kill(run, 4);
    },
  ],
  [4, sleep],
  [4, trialNotes.write],
  [4, trialOrders.withdraw],
  [3, trialPlaces.close],
  [2, trialPlaces.settle],
  [2, trialPlaces.erase],
  [2, limitForAll],
  [4, trialLimits.forOne],
  [3, trialBusy.hour],
  [3, leaveWork],
  [8, (run) => trialChains.diesAgain(run)],
  [8, (run) => trialChains.startsInLimit(run)],
  [6, (run) => trialChains.goesOnFirst(run)],
  [8, (run) => trialChains.crashesAgain(run)],
];

// Only where fluxd is updated, or each seed of the short trial would be another one than it was.
const withUpdates: typeof all = [...all, [8, trialUpdates.update], [5, trialUpdates.back]];

// One of all that can happen, by how often each does.
export const trialHappens = ({ dice, isUpdated }: TrialRun): Do => {
  const may = isUpdated ? withUpdates : all;
  let place = dice.below(may.reduce((sum, [often]) => sum + often, 0));
  const next = may.find(([often]) => {
    place -= often;
    return place < 0;
  });
  return next?.[1] ?? ((): void => {});
};
