import { rounds } from './rounds.ts';
import { trialMoves } from './trial-moves.ts';
import type { TrialRun } from './trial-run.ts';

const minute = 60_000;

// A Builder is closed by its Lead, if that may be. After a while its Lead opens it again, or somebody just
// writes to it.
const close = async (run: TrialRun): Promise<void> => {
  const { dice, team, box, dying, steps } = run;
  const one = dice.pick(team.builders);
  const lead = [...team.members].find(([, its]) => its.includes(one))?.[0] ?? '';
  const who = { to: one, by: `session:${lead}`, term: 1 };
  steps.push(`${lead} closes ${one}`);
  box().command('session.update', { closed: true }, who);
  await rounds(10);
  await trialMoves.go(run, dice.pick([1, 40]) * minute);
  if (dying.isDead() || dice.below(2) === 0) return;
  steps.push(`${lead} opens ${one}`);
  box().command('session.update', { closed: false }, who);
};

// The operator settles a Builder as it stands. Only a message brings it back.
const settle = ({ dice, team, box, now, steps }: TrialRun): void => {
  const one = dice.pick(team.builders);
  const turn = box().state(one)?.turn?.id ?? null;
  steps.push(`the operator settles ${one}`);
  box().store.append([
    {
      kind: 'session.mark',
      session: one,
      body: { name: 'place', value: { place: 'settled', turn, at: now() } },
    },
  ]);
};

// The operator deletes a Builder and brings it back.
const erase = async (run: TrialRun): Promise<void> => {
  const { dice, team, box, dying, steps } = run;
  const one = dice.pick(team.builders);
  const mark = (deleted: boolean): void => {
    box().store.append([{ kind: 'session.deleted', session: one, body: { deleted } }]);
    box().sessions.look();
  };
  steps.push(`the operator deletes ${one} for a while`);
  mark(true);
  await trialMoves.go(run, dice.pick([1, 40]) * minute);
  if (dying.isDead()) await run.startAgain(0);
  mark(false);
};

export const trialPlaces = { close, settle, erase };
