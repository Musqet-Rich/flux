import { rounds } from './rounds.ts';
import { trialCrashes } from './trial-crashes.ts';
import { trialMoves } from './trial-moves.ts';
import type { TrialRun } from './trial-run.ts';

const minute = 60_000;

const { go, managers, membersOf, hasWork } = trialMoves;

const goesFirst = '"Go on" for the last of the row';

// Whoever leads it gives it an order while it loses its work again and again, which begins the count anew.
const orderBetween = async (run: TrialRun, one: string): Promise<void> => {
  const manager = managers(run).find((by) => membersOf(run, by).includes(one));
  if (manager === undefined || run.dying.isDead()) return;
  const args = { message: { text: `between-${String(run.steps.length)}` }, mode: 'queue' } as const;
  const id = run
    .box()
    .command('session.send', args, { to: one, by: `session:${manager}`, term: 1 });
  run.steps.push(`${manager} gives ${one} an order between its losses`);
  await go(run, 30_000);
  const accepted = run.box().result(id)?.state === 'done' ? 1 : 0;
  const worked = run.read.includes(id) ? 1 : 0;
  run.count('an order in the middle of losses', { tried: 1, accepted, worked });
};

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
  let deaths = 0;
  const again = async (left: number): Promise<void> => {
    if (left === 0 || dying.isDead()) return;
    await go(run, 30_000);
    await go(run, apart * minute);
    if (dying.isDead()) return;
    if (hasOwn && hasWork(run, one) && takeOwnTurn(one))
      steps.push(`${one} takes a turn of its own`);
    if (dying.isDead()) return;
    const isDying = hasWork(run, one) && dieAtRest(one);
    if (isDying) steps.push(`${one} dies at rest`);
    const died = isDying ? 1 : 0;
    run.count('a death at rest', { tried: 1, accepted: died, worked: died });
    await rounds(10);
    deaths += died;
    // Before it is told for the third time, which would be the last.
    if (isDying && apart !== 65 && deaths === 2) await orderBetween(run, one);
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
  const accepted = run.isOut(one) ? 1 : 0;
  const worked = accepted === 1 && box().state(one)?.run === 'waiting_for_account' ? 1 : 0;
  run.count('a restart within a limit', { tried: 1, accepted, worked });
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
    const { run: how, why } = box().state(one) ?? {};
    // A service that is out is tried again in its own time, whoever asks.
    return isReady && how === 'waiting_for_account' && why !== 'service';
  });
  const last = waits.toSorted().at(-1);
  run.count(goesFirst, { tried: 1 });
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
  run.count(goesFirst, { accepted: 1, worked: now === before ? 0 : 1 });
  if (now === before && !dying.isDead()) wrong.push(`"Go on" for ${last} had to wait in the row`);
};

export const trialChains = {
  diesAgain,
  startsInLimit,
  goesOnFirst,
  crashesAgain: trialCrashes.inOwnTurns,
};
