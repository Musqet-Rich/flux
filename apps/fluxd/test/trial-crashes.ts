import { type AFile, aFile, putFile } from './a-file.ts';
import { rounds } from './rounds.ts';
import { trialMoves } from './trial-moves.ts';
import type { TrialRun } from './trial-run.ts';
import { withFile } from './with-file.ts';

const second = 1000;
const minute = 60 * second;

const { go, hasWork } = trialMoves;

// The operator writes to it, and the file of that is still on its way.
const writeWithFile = (run: TrialRun, one: string): AFile => {
  const { box, dice, steps } = run;
  const file = aFile('what it is about');
  const message = withFile(`word-with-file-${String(steps.length)}`, file);
  const mode = dice.pick(['queue', 'steer'] as const);
  steps.push(`${mode} to ${one}, whose file is not here yet`);
  box().command('session.send', { message, mode }, { to: one });
  return file;
};

// The file is kept beside the log, so it also comes to a fluxd that was just killed.
const comes = ({ box, came, now, steps }: TrialRun, file: AFile): void => {
  steps.push('the file is here');
  came.set(file.named.id, now());
  putFile(box().attachments, file);
  box().sessions.look();
};

const isToLookAt = ({ box }: TrialRun, one: string): boolean => {
  const { run, why } = box().state(one) ?? {};
  return run === 'needs_you' && why === 'cut';
};

// It finishes what it is given and leaves work running, opens a turn by itself and crashes in that. It is told
// to carry on, and does the same again, more often than Flux may have it go on.
const inOwnTurns = async (run: TrialRun): Promise<void> => {
  const { dice, team, box, dying, steps, stubborn, leftAlone, giveIn } = run;
  const isApart = dice.below(2) === 0;
  const hasFile = dice.below(2) === 0;
  // Nothing wakes a Builder meanwhile and nobody writes to it, either of which would begin the count anew.
  const one = dice.pick(isApart || hasFile ? team.builders : team.all);
  const kind = `crashes in its own turns, ${isApart ? 'over an hour apart' : 'at once'}` as const;
  steps.push(`${one} ${kind}`);
  stubborn.add(one);
  leftAlone.add(one);
  box().send(one, 'leave it running');
  let file: AFile | undefined;
  let crashes = 0;
  const again = async (left: number): Promise<void> => {
    if (left === 0 || dying.isDead()) return;
    await go(run, 30 * second);
    if (isApart) await go(run, 65 * minute);
    if (dying.isDead() || box().state(one)?.run === 'needs_you') return;
    // Not before it was at work: what the operator wrote before would wait for that file too.
    if (hasFile && hasWork(run, one)) file ??= writeWithFile(run, one);
    const crashed = hasWork(run, one) && run.dieInOwnTurn(one) ? 1 : 0;
    if (crashed === 1) steps.push(`${one} crashes in a turn of its own`);
    run.count('a crash in a turn of its own', { tried: 1, accepted: crashed, worked: crashed });
    crashes += crashed;
    await rounds(10);
    await again(left - 1);
  };
  await again(8);
  run.count(hasFile ? `${kind}, while a message waits for its files` : kind, {
    tried: 1,
    accepted: crashes > 1 ? 1 : 0,
    worked: crashes > 1 && !dying.isDead() && isToLookAt(run, one) ? 1 : 0,
  });
  if (file) comes(run, file);
  giveIn();
};

export const trialCrashes = { inOwnTurns };
