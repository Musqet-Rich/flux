import type { Random } from '../src/log/test/random.ts';
import { reportsWaiting } from '../src/team/reports-waiting.ts';
import { team as teamOf } from '../src/team/team.ts';
import type { DyingStore } from './dying-store.ts';
import { rounds } from './rounds.ts';
import type { RunningBox } from './start-box.ts';
import { teamNow } from './team-now.ts';
import { teamIn } from './team-world.ts';
import type { TrialTeam } from './trial-team.ts';

const second = 1000;

export interface TrialRun {
  readonly dice: Random;
  readonly team: TrialTeam;
  readonly box: () => RunningBox;
  readonly dying: DyingStore;
  readonly pass: (time: number) => void;
  readonly steps: string[];
  // The account of all is used up for so long.
  readonly runOut: (time: number) => void;
}

const managers = ({ box, team }: TrialRun): string[] => [...teamNow(box().store, team).keys()];
const membersOf = ({ box, team }: TrialRun, manager: string): readonly string[] =>
  teamNow(box().store, team).get(manager) ?? [];

const isAtRest = ({ box }: TrialRun, session: string): boolean =>
  box().state(session)?.doing === 'none' &&
  (box().state(session)?.background ?? []).length === 0 &&
  box().queue(session).length === 0;

// Managers that work on a wake now, or are about to get it.
const wokenNow = (run: TrialRun): string[] =>
  managers(run).filter((one) => {
    const { doing, turn } = run.box().state(one) ?? {};
    return (
      doing === 'turn' &&
      run
        .box()
        .store.values('queue', one)
        .some(({ body }) => body.what === 'wake' && body.turn === turn?.id)
    );
  });

const go = ({ pass, steps }: TrialRun, time: number): void => {
  steps.push(`${String(time / second)} s`);
  pass(time);
};

const kill = ({ dice, dying, steps }: TrialRun, within: number): void => {
  const [at, when] = [1 + dice.below(within), dice.pick(['before', 'after'] as const)];
  steps.push(`kill at write ${String(at)}, ${when} it`);
  dying.killAt(at, when);
};

const stop = (run: TrialRun, one: string): void => {
  const { dice, team, box, steps } = run;
  const { doing, turn } = box().state(one) ?? {};
  if (doing !== 'turn' || !turn) return;
  const director = teamOf.director(box().store)?.session;
  const by = director !== undefined && team.members.has(one) && dice.below(2) === 0;
  const who = by ? { by: `session:${director}`, term: 1 } : {};
  steps.push(`stop ${one}, by ${by ? 'the Director' : 'the operator'}`);
  box().command('session.stop', { turn: turn.id }, { to: one, ...who });
};

const limitForAll = (run: TrialRun) => (): void => {
  const { team, box, dying, steps, runOut } = run;
  steps.push('all work, and the account is used up');
  runOut(60 * second);
  for (const one of team.all) if (!dying.isDead()) box().send(one, 'work');
  kill(run, 60);
};

// It is at rest for a while before the kill, or not yet.
const leaveWork = (run: TrialRun) => (): void => {
  const { dice, team, box, steps } = run;
  const one = dice.pick(team.all);
  steps.push(`${one} leaves something running: ${box().send(one, 'leave it running')}`);
  kill(run, 30);
};

// Somebody becomes the Director that is not, or for a while nobody is.
const direct = ({ dice, team, box, steps }: TrialRun, mayBeNone: boolean): void => {
  const { store } = box();
  const others = team.directors.filter((one) => one !== teamOf.director(store)?.session);
  const next = mayBeNone && dice.below(4) === 0 ? null : dice.pick(others);
  steps.push(`the Director is ${String(next)}`);
  teamIn(store).direct(next);
};

// An order of a manager that comes to nothing.
const orderLate = (run: TrialRun): void => {
  const { dice, box, steps } = run;
  const by = dice.pick(managers(run));
  const to = dice.pick(membersOf(run, by));
  steps.push(`a late order of ${by} to ${to}`);
  box().command('session.stop', { turn: 'gone' }, { to, by: `session:${by}`, term: 1 });
};

const times = [5, 5, 20, 60, 120, 31 * 60];

// One thing that the operator does, or that happens to the box. Managers have half of it.
const happen = (run: TrialRun): void => {
  const { dice, team, box, dying, steps } = run;
  const one = dice.pick(dice.below(2) === 0 ? team.all : managers(run));
  const passes = (): void => {
    go(run, dice.pick(times) * second);
  };
  dice.pick([
    passes,
    passes,
    passes,
    () => {
      const mode = dice.pick(['queue', 'steer'] as const);
      steps.push(`${mode} to ${one}: ${box().send(one, 'word', mode)}`);
    },
    () => {
      stop(run, wokenNow(run)[0] ?? one);
    },
    // Its members go on, and what they report may not wake it.
    () => {
      const manager = dice.pick(managers(run));
      stop(run, manager);
      for (const member of membersOf(run, manager)) {
        if (!dying.isDead()) box().send(member, 'go on');
      }
    },
    () => {
      const name = dice.pick(['session.compact', 'session.clear'] as const);
      steps.push(`${name} ${one}`);
      box().command(name, {}, { to: one });
    },
    () => {
      orderLate(run);
    },
    () => {
      direct(run, true);
    },
    () => {
      kill(run, 12);
    },
    // One limit for the whole team, and the kill can come in the row after it.
    limitForAll(run),
    leaveWork(run),
    // Right when wakes are given.
    () => {
      kill(run, 4);
      go(run, dice.pick([5, 120]) * second);
    },
  ])();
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

export const trialSteps = { isAtRest, direct, happen, comeToRest };
