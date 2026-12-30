import type { Random } from '../src/log/test/random.ts';
import type { DyingStore } from './dying-store.ts';
import { rounds } from './rounds.ts';
import type { RunningBox } from './start-box.ts';
import type { TrialTeam } from './trial-team.ts';

const second = 1000;

export interface TrialRun {
  readonly dice: Random;
  readonly team: TrialTeam;
  readonly box: () => RunningBox;
  readonly dying: DyingStore;
  readonly pass: (time: number) => void;
  readonly steps: string[];
}

const isAtRest = ({ box }: TrialRun, session: string): boolean =>
  box().state(session)?.doing === 'none' && box().queue(session).length === 0;

// Managers that work on a wake now, or are about to get it.
const wokenNow = ({ team, box }: TrialRun): string[] =>
  [...team.members.keys()].filter((one) => {
    const { doing, turn } = box().state(one) ?? {};
    return (
      doing === 'turn' &&
      box()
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

const stop = ({ dice, team, box, steps }: TrialRun, one: string): void => {
  const { doing, turn } = box().state(one) ?? {};
  if (doing !== 'turn' || !turn) return;
  const by = team.members.get(team.boss)?.includes(one) === true && dice.below(2) === 0;
  const who = by ? { by: `session:${team.boss}`, term: 1 } : {};
  steps.push(`stop ${one}, by ${by ? 'the Director' : 'the operator'}`);
  box().command('session.stop', { turn: turn.id }, { to: one, ...who });
};

const times = [5, 5, 20, 60, 120, 31 * 60];

// One thing that the operator does, or that happens to the box. Managers have half of it.
const happen = (run: TrialRun): void => {
  const { dice, team, box, dying, steps } = run;
  const one = dice.pick(dice.below(2) === 0 ? team.all : [...team.members.keys()]);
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
      const manager = dice.pick([...team.members.keys()]);
      stop(run, manager);
      for (const member of team.members.get(manager) ?? []) {
        if (!dying.isDead()) box().send(member, 'go on');
      }
    },
    () => {
      const name = dice.pick(['session.compact', 'session.clear'] as const);
      steps.push(`${name} ${one}`);
      box().command(name, {}, { to: one });
    },
    // An order of a manager that comes to nothing.
    () => {
      const by = dice.pick([...team.members.keys()]);
      const to = dice.pick(team.members.get(by) ?? []);
      steps.push(`a late order of ${by} to ${to}`);
      box().command('session.stop', { turn: 'gone' }, { to, by: `session:${by}`, term: 1 });
    },
    () => {
      kill(run, 12);
    },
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
  const named = new Set(
    box()
      .store.values('queue')
      .flatMap(({ body }) =>
        body.status === 'given' ? (body.reports ?? []).map(({ id }) => id) : [],
      ),
  );
  const isOver =
    team.all.every((one) => isAtRest(run, one)) &&
    box()
      .bodies('report')
      .every(({ id }) => named.has(id));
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

export const trialSteps = { isAtRest, happen, comeToRest };
