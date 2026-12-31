import { rounds } from './rounds.ts';
import { trialMoves } from './trial-moves.ts';
import type { TrialRun } from './trial-run.ts';

const minute = 60_000;

const { go, managers, membersOf } = trialMoves;

const has = ({ box }: TrialRun, one: string): boolean =>
  (box().state(one)?.background ?? []).length > 0;

// It leaves work running and dies at rest, is told, starts it again and dies again.
const diesAgain = async (run: TrialRun): Promise<void> => {
  const { dice, team, box, dying, steps, stubborn, dieAtRest, takeOwnTurn, giveIn } = run;
  const apart = dice.pick([0, 1, 65]);
  // Over an hour apart it is told each time, until that was often enough. Nothing wakes a Builder meanwhile
  // and nobody writes to it, either of which would begin the count anew.
  const [one, times] =
    apart === 65
      ? [dice.pick(team.builders), 8 + dice.below(5)]
      : [dice.pick(team.all), 5 + dice.below(8)];
  steps.push(`${one} dies at rest up to ${String(times)} times, ${String(apart)} minutes apart`);
  // With a turn of its own before each death, which is nobody's word.
  const hasOwn = dice.below(2) === 0;
  stubborn.add(one);
  if (apart === 65) run.leftAlone.add(one);
  box().send(one, 'leave it running');
  const again = async (left: number): Promise<void> => {
    if (left === 0 || dying.isDead()) return;
    await go(run, 30_000);
    await go(run, apart * minute);
    if (dying.isDead()) return;
    if (hasOwn && has(run, one) && takeOwnTurn(one)) steps.push(`${one} takes a turn of its own`);
    if (dying.isDead()) return;
    if (has(run, one) && dieAtRest(one)) steps.push(`${one} dies at rest`);
    await rounds(10);
    await again(left - 1);
  };
  await again(times);
  giveIn();
};

// Its turn ends at a limit with work running, fluxd starts again, and only then the account is back.
const startsInLimit = async (run: TrialRun): Promise<void> => {
  const { dice, team, box, dying, steps, stubborn, runOut, startAgain, giveIn } = run;
  const one = dice.pick(team.all);
  const long = dice.pick([10, 40, 8 * 60]);
  steps.push(
    `${one} is at a limit of ${String(long)} minutes with work running, and fluxd starts again`,
  );
  runOut(long * minute);
  stubborn.add(one);
  box().send(one, 'leave it running');
  await go(run, minute);
  stubborn.delete(one);
  if (!dying.isDead() && dice.below(3) === 0) {
    const manager = managers(run).find((by) => membersOf(run, by).includes(one));
    if (manager !== undefined)
      box().command(
        'session.send',
        { message: { text: 'an order' }, mode: 'queue' },
        { to: one, by: `session:${manager}`, term: 1 },
      );
  }
  await startAgain(dice.pick([0, 10, 180]) * 1000);
  await go(run, (long + 3) * minute);
  giveIn();
};

// The account is there again, and somebody has the last of the row go on, before it was looked for.
const goesOnFirst = async (run: TrialRun): Promise<void> => {
  const { team, box, dying, steps, runOut, wrong } = run;
  runOut(20 * minute);
  for (const one of team.all) if (!dying.isDead()) box().send(one, 'work');
  await go(run, 20 * minute + 5000);
  if (dying.isDead()) return;
  const waits = team.all.filter((one) => {
    const isReady = box()
      .queue(one)
      .some(({ status }) => status === 'waiting');
    return isReady && box().state(one)?.run === 'waiting_for_account';
  });
  const last = waits.toSorted().at(-1);
  if (last === undefined || waits.length < 2) return;
  // A turn that ended just before then has Flux wait for longer than the account does.
  const outUntil = box()
    .store.values('account.state')
    .map(({ body }) => body.outUntil ?? 0);
  if (Math.max(...outUntil) > run.now()) return;
  steps.push(
    `"Go on" for ${last}, the last of ${String(waits.length)}, right after the account is back`,
  );
  const before = box()
    .bodies('queue', last)
    .filter(({ status }) => status === 'given').length;
  box().command('session.continue', {}, { to: last });
  await rounds(40);
  const now = box()
    .bodies('queue', last)
    .filter(({ status }) => status === 'given').length;
  if (now === before && !dying.isDead()) wrong.push(`"Go on" for ${last} had to wait in the row`);
};

export const trialChains = { diesAgain, startsInLimit, goesOnFirst };
