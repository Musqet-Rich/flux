import type { AgentMessage, TurnEnd } from '../src/agent/agent.ts';
import type { Script, Step } from '../src/agent/script.ts';
import type { LogStore } from '../src/log/log-store.ts';
import type { Random } from '../src/log/test/random.ts';
import { rounds } from './rounds.ts';
import { teamIn } from './team-world.ts';

const minute = 60_000;

// A Director, another session that may become it, two Leads, and two Builders of each.
export interface TrialTeam {
  // All that may be Director. The first one is at the start.
  readonly directors: readonly string[];
  // Of each Lead its Builders.
  readonly members: ReadonlyMap<string, readonly string[]>;
  readonly builders: readonly string[];
  readonly all: readonly string[];
}

// Written into this log, each at rest.
export const trialTeam = (log: LogStore): TrialTeam => {
  const { add, direct } = teamIn(log);
  const directors = [add('boss'), add('next')];
  direct(directors[0] ?? null);
  const members = new Map<string, readonly string[]>();
  for (const name of ['web', 'relay']) {
    const lead = add(name, 'director');
    members.set(lead, [add(`${name} one`, lead), add(`${name} two`, lead)]);
  }
  const builders = [...members.values()].flat();
  const all = [...directors, ...members.keys(), ...builders];
  const body = { run: 'finished', doing: 'none' } as const;
  log.append(all.map((session) => ({ kind: 'session.state', session, term: 1, body })));
  return { directors, members, builders, all };
};

export interface Acting {
  readonly dice: Random;
  // Of each manager its members, as it is now.
  readonly managers: () => ReadonlyMap<string, readonly string[]>;
  readonly now: () => number;
  // Whose agent has this message.
  readonly sessionOf: (id: string) => string;
  // Whether the account of all is used up, so that every turn ends with that.
  readonly isOut: () => boolean;
  // Everybody does as asked from then on, and says so.
  readonly isCalm: () => boolean;
  // Of each message all that its agent got, by its id.
  readonly texts: Map<string, string>;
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
export const trialScript = (acting: Acting): Script => {
  const { dice, managers, now, sessionOf, isOut, isCalm, texts } = acting;
  let [orders, works] = [0, 0];
  const order = (session: string): Step[] => {
    const members = managers().get(session);
    if (members === undefined || dice.below(2) === 0) return [];
    orders += 1;
    const message = `order-${String(orders)}`;
    const mode = dice.pick(['queue', 'steer']);
    return [{ do: 'call', tool: 'flux_send', input: { to: dice.pick(members), message, mode } }];
  };
  // Something that outlives the turn, and that a kill may end.
  const leaves = (): Step => {
    works += 1;
    const until = rounds(dice.below(400));
    return { do: 'background', id: `work-${String(works)}`, until, reply: done };
  };
  const limit = (): Step =>
    over({ how: 'out', why: 'limit', reason: 'No more.', resetsAt: now() + 3 * minute });
  const ends = (): readonly Step[] =>
    dice.pick([
      () => [leaves(), ...done],
      () => done,
      () => done,
      () => [say('At it.'), report('progress', 'none')],
      () => [say('Which one?'), report('question', 'manager')],
      () => [report('blocked', 'operator')],
      () => [say('I say nothing of it.')],
      () => [{ do: 'crash' } as const],
      () => [{ do: 'crash', unsaved: true } as const],
      () => [broken],
      () => [limit()],
    ])();
  const waits = (): Step => ({ do: 'wait', until: rounds(dice.below(12)) });
  return (messages: readonly AgentMessage[]) => {
    for (const { id, text } of messages) texts.set(id, text);
    const [first] = messages;
    if (first?.text.includes(failNow) === true) return [broken];
    if (isCalm()) return done;
    if (first?.text.includes('leave it running') === true) return [leaves(), ...done];
    if (isOut()) return [waits(), limit()];
    return [waits(), ...order(sessionOf(first?.id ?? '')), waits(), ...ends()];
  };
};
