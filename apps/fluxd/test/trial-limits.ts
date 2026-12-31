import { rounds } from './rounds.ts';
import { trialMoves } from './trial-moves.ts';
import type { TrialRun } from './trial-run.ts';

const minute = 60_000;

const atWork = ({ box }: TrialRun, one: string): string | undefined => {
  const { doing, turn } = box().state(one) ?? {};
  return doing === 'turn' ? turn?.id : undefined;
};

const howEnded = ({ box }: TrialRun, turn: string): string | undefined =>
  box()
    .bodies('turn.ended')
    .find((one) => one.turn === turn)?.how;

// The turn of one ends at the limit of the account that most of them use together, while the turns that others
// have begun before go on to their own end.
const forOne = async (run: TrialRun): Promise<void> => {
  const { dice, team, box, own, dying, steps } = run;
  const free = team.all.filter((its) => !own.has(its) && box().state(its)?.doing === 'none');
  if (free.length === 0) return;
  const one = dice.pick(free);
  const others = free.filter((its) => its !== one);
  steps.push(`${one} comes to a limit while others work on`);
  for (const other of others.slice(0, 3)) if (!dying.isDead()) box().send(other, 'work on');
  await rounds(40);
  if (dying.isDead()) return;
  const turns = others.flatMap((other) => atWork(run, other) ?? []);
  run.runOut(20 * minute, ['shared']);
  box().send(one, 'work');
  await rounds(60);
  if (dying.isDead()) return;
  const isIn = box().state(one)?.run === 'waiting_for_account';
  const working = turns.filter((turn) => howEnded(run, turn) === undefined);
  await rounds(200);
  const accepted = isIn && working.length > 0 ? 1 : 0;
  const isOver = working.some((turn) => howEnded(run, turn) === 'finished');
  run.count('a limit of one while others work on', {
    tried: 1,
    accepted,
    worked: accepted === 1 && isOver ? 1 : 0,
  });
  await trialMoves.go(run, 2 * minute);
};

export const trialLimits = { forOne };
