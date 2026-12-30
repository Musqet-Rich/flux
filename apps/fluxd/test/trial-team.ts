import type { AgentMessage, TurnEnd } from '../src/agent/agent.ts';
import type { Script, Step } from '../src/agent/script.ts';
import type { LogStore } from '../src/log/log-store.ts';
import type { Random } from '../src/log/test/random.ts';
import { rounds } from './rounds.ts';
import { teamIn } from './team-world.ts';

const minute = 60_000;

// A Director, two Leads, and two Builders of each.
export interface TrialTeam {
  readonly boss: string;
  // Of each manager its members.
  readonly members: ReadonlyMap<string, readonly string[]>;
  readonly all: readonly string[];
}

// Written into this log, each at rest.
export const trialTeam = (log: LogStore): TrialTeam => {
  const { add, direct } = teamIn(log);
  const boss = add('boss');
  direct(boss);
  const members = new Map<string, readonly string[]>();
  for (const name of ['web', 'relay']) {
    const lead = add(name, 'director');
    members.set(lead, [add(`${name} one`, lead), add(`${name} two`, lead)]);
  }
  const leads = [...members.keys()];
  const all = [boss, ...leads, ...[...members.values()].flat()];
  const body = { run: 'finished', doing: 'none' } as const;
  log.append(all.map((session) => ({ kind: 'session.state', session, term: 1, body })));
  return { boss, members: new Map([[boss, leads], ...members]), all };
};

export interface Acting {
  readonly dice: Random;
  readonly team: () => TrialTeam;
  readonly now: () => number;
  // Whose agent has this message.
  readonly sessionOf: (id: string) => string;
  // Everybody does as asked from then on, and says so.
  readonly isCalm: () => boolean;
}

const say = (text: string): Step => ({ do: 'say', text });
const report = (kind: string, needs: string): Step => ({
  do: 'call',
  tool: 'flux_report',
  input: { kind, needs, status: `This is ${kind}.` },
});
const done = [say('Done.'), report('done', 'none')];
const over = (as: TurnEnd): Step => ({ do: 'end-turn', as });
const broken = over({ how: 'failed', why: 'other', reason: 'It broke.' });

// Whoever gets this message fails, also when all is calm.
const failNow = 'fail now';

// What each agent does with what it was given: works a while, writes orders if it leads somebody, and ends
// in one of all the ways there are.
export const trialScript = ({ dice, team, now, sessionOf, isCalm }: Acting): Script => {
  let orders = 0;
  const order = (session: string): Step[] => {
    const members = team().members.get(session);
    if (members === undefined || dice.below(2) === 0) return [];
    orders += 1;
    const message = `order-${String(orders)}`;
    const mode = dice.pick(['queue', 'steer']);
    return [{ do: 'call', tool: 'flux_send', input: { to: dice.pick(members), message, mode } }];
  };
  const ends = (): readonly Step[] =>
    dice.pick([
      () => done,
      () => done,
      () => [say('At it.'), report('progress', 'none')],
      () => [say('Which one?'), report('question', 'manager')],
      () => [report('blocked', 'operator')],
      () => [say('I say nothing of it.')],
      () => [{ do: 'crash' } as const],
      () => [{ do: 'crash', unsaved: true } as const],
      () => [broken],
      () => [over({ how: 'out', why: 'limit', reason: 'No more.', resetsAt: now() + 3 * minute })],
    ])();
  const works = (): Step => ({ do: 'wait', until: rounds(dice.below(12)) });
  return ([first]: readonly AgentMessage[]) => {
    if (first?.text.includes(failNow) === true) return [broken];
    if (isCalm()) return done;
    return [works(), ...order(sessionOf(first?.id ?? '')), works(), ...ends()];
  };
};
