import { reportsWaiting } from '../src/team/reports-waiting.ts';
import { rounds } from './rounds.ts';
import { trialBusy } from './trial-busy.ts';
import { trialChains } from './trial-chains.ts';
import { trialLimits } from './trial-limits.ts';
import { trialMoves } from './trial-moves.ts';
import { trialNotes } from './trial-notes.ts';
import { trialOrders } from './trial-orders.ts';
import { trialPlaces } from './trial-places.ts';
import type { TrialRun } from './trial-run.ts';

const second = 1000;
const { managers, membersOf, wokenNow, go, kill, stop, limitForAll, leaveWork, direct, orderLate } =
  trialMoves;

const isAtRest = ({ box }: TrialRun, session: string): boolean =>
  box().state(session)?.doing === 'none' &&
  (box().state(session)?.background ?? []).length === 0 &&
  !(box().state(session)?.pullRequests ?? []).some(({ waits }) => waits) &&
  box().queue(session).length === 0;

// Most of them could not work now, whatever came.
const isStanding = ({ box, team }: TrialRun): boolean =>
  team.all.filter((one) => {
    const { run, why } = box().state(one) ?? {};
    return run === 'waiting_for_account' || (run === 'needs_you' && why !== 'question');
  }).length *
    2 >
  team.all.length;

// As a person does who looks now and then, and not at night.
const answer = (run: TrialRun): void => {
  const { dice, team, box, dying, steps, now } = run;
  if ((now() / 3_600_000) % 24 < 7) return;
  for (const one of team.all) {
    if (dying.isDead()) return;
    const isHeld = box()
      .queue(one)
      .some(({ status }) => status === 'held');
    if (box().state(one)?.doing !== 'none' || dice.below(6) > 0) continue;
    if (isHeld || (dice.below(2) === 0 && box().state(one)?.run === 'needs_you')) {
      steps.push(`"Go on" for ${one}`);
      box().command('session.continue', {}, { to: one });
    } else if (box().state(one)?.run === 'needs_you')
      steps.push(`an answer to ${one}: ${box().send(one, 'an answer')}`);
  }
};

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

// One thing that the operator does, or that happens to the box, and then some time.
const happen = async (run: TrialRun): Promise<void> => {
  const { dice, dying } = run;
  let place = dice.below(all.reduce((sum, [often]) => sum + often, 0));
  const next = all.find(([often]) => {
    place -= often;
    return place < 0;
  });
  await next?.[1](run);
  if (dying.isDead()) return;
  await go(run, dice.pick([10, 60, 120, 300]) * second);
  if (!dying.isDead()) answer(run);
};

// Until nobody has anything to do, however long limits and pauses take.
const comeToRest = async (run: TrialRun, left: number): Promise<void> => {
  const { box, team, pass } = run;
  await rounds(30);
  const isOver =
    team.all.every((one) => isAtRest(run, one)) &&
    managers(run).every((one) => reportsWaiting(box().store, one).count === 0);
  if (isOver || left === 0) return;
  for (const one of team.all) {
    const isHeld = box()
      .queue(one)
      .some(({ status }) => status === 'held');
    if (isHeld && box().state(one)?.doing === 'none')
      box().command('session.continue', {}, { to: one });
  }
  pass(30 * second);
  await comeToRest(run, left - 1);
};

export const trialSteps = { isStanding, isAtRest, happen, comeToRest };
