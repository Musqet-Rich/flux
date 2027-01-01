import { team as teamOf } from '../src/team/team.ts';
import { rounds } from './rounds.ts';
import { teamNow } from './team-now.ts';
import { teamIn } from './team-world.ts';
import type { TrialRun } from './trial-run.ts';

const second = 1000;

const managers = ({ box, team }: TrialRun): string[] => [...teamNow(box().store, team).keys()];
const membersOf = ({ box, team }: TrialRun, manager: string): readonly string[] =>
  teamNow(box().store, team).get(manager) ?? [];

const hasWork = ({ box }: TrialRun, one: string): boolean =>
  (box().state(one)?.background ?? []).length > 0;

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

// From one look to the next: 2.5 seconds more each time up to half a minute, and in a long wait half as
// much again, up to 5 minutes. Whole milliseconds, as the log takes no others.
const nextPiece = (piece: number): number =>
  piece < 30 * second ? piece + 2.5 * second : Math.min(Math.round(piece * 1.5), 300 * second);

// The time passes in pieces: small ones first, as much is due right after something happened.
const go = async (run: TrialRun, time: number): Promise<void> => {
  run.steps.push(`${String(time / second)} s`);
  const on = async (left: number, piece: number): Promise<void> => {
    if (left <= 0 || run.dying.isDead()) return;
    run.pass(Math.min(left, piece));
    await rounds(6);
    await on(left - piece, nextPiece(piece));
  };
  await on(time, 5 * second);
};

const kill = ({ dice, dying, steps, count }: TrialRun, within: number): void => {
  const [at, when] = [1 + dice.below(within), dice.pick(['before', 'after'] as const)];
  steps.push(`kill at write ${String(at)}, ${when} it`);
  count('a kill', { tried: 1 });
  dying.killAt(at, when);
};

const untilInTurn = async (run: TrialRun, one: string, left: number): Promise<void> => {
  if (left === 0 || run.dying.isDead() || run.box().state(one)?.doing === 'turn') return;
  await rounds(1);
  await untilInTurn(run, one, left - 1);
};

// Begins a turn first if it is in none: at rest there is nothing to stop.
const stop = async (run: TrialRun, one: string): Promise<void> => {
  const { dice, team, box, dying, steps } = run;
  if (box().state(one)?.doing !== 'turn') box().send(one, 'work');
  await untilInTurn(run, one, 30);
  if (dying.isDead()) return;
  const { doing, turn } = box().state(one) ?? {};
  if (doing !== 'turn' || !turn) return;
  const director = teamOf.director(box().store)?.session;
  const by = director !== undefined && team.members.has(one) && dice.below(2) === 0;
  const who = by ? { by: `session:${director}`, term: 1 } : {};
  steps.push(`stop ${one}, by ${by ? 'the Director' : 'the operator'}`);
  box().command('session.stop', { turn: turn.id }, { to: one, ...who });
};

const limitForAll = (run: TrialRun): void => {
  const { dice, team, box, dying, steps, runOut } = run;
  steps.push('all work, and an account is used up');
  runOut(dice.pick([20, 70]) * 60 * second, dice.pick([['shared', 'own'], ['shared'], ['own']]));
  for (const one of team.all) if (!dying.isDead()) box().send(one, 'work');
  if (dice.below(2) === 0) kill(run, 60);
};

// It is at rest for a while before the kill, or not yet.
const leaveWork = (run: TrialRun): void => {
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
const orderLate = (run: TrialRun, by = run.dice.pick(managers(run))): void => {
  const { dice, box, steps } = run;
  const to = dice.pick(membersOf(run, by));
  steps.push(`a late order of ${by} to ${to}`);
  box().command('session.stop', { turn: 'gone' }, { to, by: `session:${by}`, term: 1 });
  // One that is Director no more is not woken for it.
  const isDirector = teamOf.director(box().store)?.session === by;
  if (isDirector && !run.dying.isDead()) direct(run, false);
};

// What one step of a trial is made of.
export const trialMoves = {
  managers,
  membersOf,
  hasWork,
  wokenNow,
  go,
  kill,
  untilInTurn,
  stop,
  limitForAll,
  leaveWork,
  direct,
  orderLate,
};
