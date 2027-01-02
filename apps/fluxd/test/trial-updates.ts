import type { BoxUpdate } from '@flux/protocol';

import { saidUpdate } from '../src/update/said-update.ts';
import { BOX } from './box-log.ts';
import { rounds } from './rounds.ts';
import type { RunKind } from './trial-count.ts';
import { trialMoves } from './trial-moves.ts';
import type { TrialRun } from './trial-run.ts';

const second = 1000;
const minute = 60 * second;
// In pieces of half a minute: an update waits for ten minutes at most.
const longest = 21;

const said = ({ box }: TrialRun) => saidUpdate.last(box().store, BOX)?.body;

// What the one that the operator went back to says: of the version that was left that it was taken back, and of
// another one that was under way just then that it came to nothing. What ended before that stays as it is.
const saysAfter = (last: BoxUpdate | undefined, from: string): Partial<BoxUpdate> => {
  if (last?.version === undefined || last.version === null || last.version === from)
    return { state: 'taken_back', version: from };
  const isUnderWay = ['loading', 'waiting', 'restarting'].includes(last.state);
  return { state: isUnderWay ? 'failed' : last.state, version: last.version };
};

// The operator goes back, and the one before starts in place of the one that runs, or of one that never did.
const startBefore = async (run: TrialRun, kinds: readonly RunKind[]): Promise<void> => {
  const { dice, versions, now, startNext, steps, count } = run;
  const from = versions.inForce().version;
  const says = saysAfter(said(run), from);
  if (!versions.goBack(now())) return;
  steps.push(`the operator goes back from ${from}`);
  await startNext(dice.pick([0, 10, 180]) * second);
  const last = said(run);
  const isSaid = last?.state === says.state && last?.version === says.version;
  for (const kind of kinds) count(kind, { accepted: 1, worked: isSaid ? 1 : 0 });
  if (!isSaid) run.wrong.push(`gone back from ${from}, it says ${JSON.stringify(last)}`);
};

const backAs = async (run: TrialRun, kinds: readonly RunKind[]): Promise<void> => {
  for (const kind of kinds) run.count(kind, { tried: 1 });
  await startBefore(run, kinds);
};

const back = (run: TrialRun): Promise<void> => backAs(run, ['a way back']);

// People write meanwhile, and what they wrote may not begin before the next version.
const untilItEnds = async (run: TrialRun, left: number): Promise<void> => {
  const { dice, team, box, dying, versions, updates, steps } = run;
  if (dying.isDead() || versions.isEnding() || updates().underWay === undefined || left === 0)
    return;
  if (dice.below(3) === 0) {
    const one = dice.pick(team.all);
    steps.push(`meanwhile to ${one}: ${box().send(one, 'word', dice.pick(['queue', 'steer']))}`);
  }
  if (dice.below(40) === 0) updates().hurry();
  await trialMoves.go(run, 30 * second);
  await untilItEnds(run, left - 1);
};

// Somebody who is free begins a turn that only an update ends. Gives back whether anybody did.
const workOn = async (run: TrialRun): Promise<boolean> => {
  const { dice, team, box, dying, steps } = run;
  const free = team.all.filter((one) => {
    const { doing, run: how } = box().state(one) ?? {};
    return doing === 'none' && how !== 'waiting_for_account' && box().queue(one).length === 0;
  });
  if (free.length === 0) return false;
  const one = dice.pick(free);
  steps.push(`${one} works without an end: ${box().send(one, 'work without an end')}`);
  await trialMoves.untilInTurn(run, one, 30);
  return !dying.isDead() && box().state(one)?.doing === 'turn';
};

const updateOnce = async (run: TrialRun): Promise<void> => {
  const { dice, team, box, dying, versions, updates, steps, count, now, startNext } = run;
  const isNow = dice.below(3) === 0;
  steps.push(`an update${isNow ? ', now' : ''}`);
  count('an update', { tried: 1 });
  const isLong = dice.below(2) === 0 && (await workOn(run));
  if (dying.isDead()) return;
  for (const one of team.all) if (dice.below(3) === 0) box().send(one, 'work');
  await rounds(dice.below(12));
  if (dice.below(4) === 0) trialMoves.kill(run, 30);
  const begun = now();
  void updates().begin({ now: isNow });
  await untilItEnds(run, longest);
  if (isNow && now() - begun > minute) run.wrong.push('an update that was to come at once waited');
  const hasWaited = now() - begun >= 10 * minute && !dying.isDead();
  if (isLong && !isNow) {
    const went = hasWaited ? 1 : 0;
    count('an update that waits for ten minutes', { tried: 1, accepted: went, worked: went });
  }
  // Whoever starts next after a kill finds what it left.
  if (dying.isDead()) return;
  if (!versions.isEnding()) {
    run.wrong.push(`an update does not end: ${JSON.stringify(said(run))}`);
    return;
  }
  // The new one may never come up.
  if (dice.below(4) === 0) {
    await backAs(run, ['a way back', 'a way back from a version that never came up']);
    return;
  }
  await startNext(dice.pick([0, 3, 60]) * second);
  const last = said(run);
  const isDone = last?.state === 'updated' && last.version === versions.inForce().version;
  count('an update', { accepted: 1, worked: isDone ? 1 : 0 });
  if (!isDone) run.wrong.push(`after an update it says ${JSON.stringify(last)}`);
};

const update = async (run: TrialRun): Promise<void> => {
  await updateOnce(run);
  // Whoever still works without an end comes to one.
  run.giveIn();
};

// fluxd is updated while the team works, and the operator goes back.
export const trialUpdates = { update, back };
