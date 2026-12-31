import { rounds } from './rounds.ts';
import { trialMoves } from './trial-moves.ts';
import type { TrialRun } from './trial-run.ts';

const { managers, membersOf } = trialMoves;

// A manager gives an order that waits, and takes it back: before its agent has it, or too late.
const withdraw = async (run: TrialRun): Promise<void> => {
  const { dice, box, dying, steps } = run;
  const manager = dice.pick(managers(run));
  const to = dice.pick(membersOf(run, manager));
  const who = { to, by: `session:${manager}`, term: 1 };
  const onlyToKnow = dice.below(3) === 0;
  const args = {
    message: { text: `taken-back-${String(steps.length)}` },
    mode: 'queue' as const,
    onlyToKnow,
  };
  const id = box().command('session.send', args, who);
  steps.push(`${manager} gives ${id} to ${to} and takes it back`);
  await rounds(dice.pick([0, 0, 3, 40]));
  if (!dying.isDead()) box().command('cancel', { command: id }, who);
};

export const trialOrders = { withdraw };
