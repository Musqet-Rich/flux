import { team as teamOf } from '../src/team/team.ts';
import { rounds } from './rounds.ts';
import { trialMoves } from './trial-moves.ts';
import type { TrialRun } from './trial-run.ts';
import { trialSteps } from './trial-steps.ts';

const second = 1000;
// In looks of half a minute each: more than an hour, which is as far back as any pause goes.
const longest = 150;

const sendAll = ({ box }: TrialRun, to: Iterable<string>, text: string): void => {
  for (const one of to) box().send(one, text);
};

// Each Lead gives an order, and fluxd is killed when it stands in the log and nothing came of it yet.
const orderOverKill = async ({ box, team, dying, startAgain }: TrialRun): Promise<void> => {
  dying.killAt(1, 'before');
  for (const [lead, [one = '']] of team.members) {
    const args = { message: { text: 'an order before the kill' }, mode: 'queue' } as const;
    box().command('session.send', args, { to: one, by: `session:${lead}`, term: 1 });
  }
  await rounds(10);
  await startAgain(0);
};

// Whatever was done to it before, all is told in the end.
const inPeace = async (run: TrialRun): Promise<void> => {
  const { team, dying, startAgain } = run;
  trialMoves.direct(run, false);
  // The last kill can come after the last look at that, and one that is dead hears nobody.
  if (dying.isDead()) await startAgain(0);
  // It lets go of what is held, and lifts each Stop.
  sendAll(run, team.all, 'the last');
  await trialSteps.comeToRest(run, longest);
  await orderOverKill(run);
  await trialSteps.comeToRest(run, longest);
  // Each Lead fails, all of their members report, and fluxd starts again before anybody is woken for it.
  sendAll(run, team.members.keys(), 'fail now');
  await rounds(60);
  sendAll(run, team.builders, 'once more');
  await rounds(60);
  await startAgain(180 * second);
  await trialSteps.comeToRest(run, longest);
  // Once more without that, so nothing but the reports themselves can tell that a wake is due, and to
  // another Director, which nobody else writes to. The one before has an order that came to nothing, and
  // is not woken for it. Then the first one is it again.
  trialMoves.orderLate(run, teamOf.director(run.box().store)?.session);
  sendAll(run, team.builders, 'and again');
  await trialSteps.comeToRest(run, longest);
  // Longer than any pause between two wakes, so one that it should not get would have come.
  await trialMoves.go(run, 330 * second);
  trialMoves.direct(run, false);
  sendAll(run, team.builders, 'the very last');
  await trialSteps.comeToRest(run, longest);
};

export const trialEnding = { sendAll, inPeace };
