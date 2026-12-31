import { rounds } from './rounds.ts';
import { trialMoves } from './trial-moves.ts';
import type { TrialRun } from './trial-run.ts';

const second = 1000;
const minute = 60 * second;
const many = 10;

// When this manager was woken in the last hour, the newest last.
const wokenIn = ({ box, now }: TrialRun, manager: string): number[] =>
  box()
    .store.values('queue', manager)
    .filter(({ body, time }) => {
      return body.what === 'wake' && body.status === 'given' && time > now() - 60 * minute;
    })
    .map(({ time }) => time)
    .toSorted((a, b) => a - b);

// One of its Builders reports again and again, so a Lead is woken every two minutes, until that is too often.
const hour = async (run: TrialRun): Promise<void> => {
  const { dice, team, box, dying, steps } = run;
  const lead = dice.pick([...team.members.keys()]);
  const builders = team.members.get(lead) ?? [];
  steps.push(`the Builders of ${lead} report every two minutes`);
  const again = async (left: number): Promise<void> => {
    if (left === 0 || dying.isDead()) return;
    box().send(builders[left % builders.length] ?? '', 'only report');
    await rounds(20);
    await trialMoves.go(run, 125 * second);
    await again(left - 1);
  };
  await again(many + 5);
  if (dying.isDead()) return;
  const woken = wokenIn(run, lead);
  const isLonger = woken.some((at, place) => {
    return place >= many && at - Number(woken[place - 1]) >= 5 * minute;
  });
  run.count('a longer pause after 10 wakes in an hour', {
    tried: 1,
    accepted: woken.length >= many ? 1 : 0,
    worked: isLonger ? 1 : 0,
  });
};

export const trialBusy = { hour };
