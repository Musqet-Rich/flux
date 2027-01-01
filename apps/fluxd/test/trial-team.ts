import type { AgentMessage, TurnEnd } from '../src/agent/agent.ts';
import type { Script, Step } from '../src/agent/script.ts';
import type { LogStore } from '../src/log/log-store.ts';
import type { Random } from '../src/log/test/random.ts';
import { rounds } from './rounds.ts';
import type { TrialAccounts } from './trial-accounts.ts';
import { trialGives } from './trial-gives.ts';
import { trialRequests } from './trial-requests.ts';
import { teamIn } from './team-world.ts';

// How many Leads there are, and Builders of each.
export interface TeamSize {
  readonly leads: 2 | 3;
  readonly each: 2 | 3;
  // Whether what fluxd keeps of each manager is set beside a full look after each write. That takes nearly as
  // long as all the rest.
  readonly isCompared?: boolean;
  // Whether fluxd is updated now and then, and the operator goes back.
  readonly isUpdated?: boolean;
}

// A Director, another session that may become it, some Leads, and some Builders of each.
export interface TrialTeam {
  // All that may be Director. The first one is at the start.
  readonly directors: readonly string[];
  // Of each Lead its Builders.
  readonly members: ReadonlyMap<string, readonly string[]>;
  readonly builders: readonly string[];
  readonly all: readonly string[];
}

// Written into this log, each at rest. The last Builder of each Lead has an account of its own.
export const trialTeam = (
  log: LogStore,
  { leads, each }: TeamSize,
  own: Set<string>,
): TrialTeam => {
  const { add, direct } = teamIn(log);
  const directors = [add('boss'), add('next')];
  direct(directors[0] ?? null);
  const members = new Map<string, readonly string[]>();
  for (const name of ['web', 'relay', 'app'].slice(0, leads)) {
    const lead = add(name, 'director');
    const names = ['one', 'two', 'three'].slice(0, each);
    const its = names.map((one, at) =>
      add(`${name} ${one}`, lead, at === each - 1 ? 'pi' : 'claude'),
    );
    own.add(its.at(-1) ?? '');
    members.set(lead, its);
  }
  const builders = [...members.values()].flat();
  const all = [...directors, ...members.keys(), ...builders];
  const body = { run: 'finished', doing: 'none' } as const;
  log.append(all.map((session) => ({ kind: 'session.state', session, term: 1, body })));
  return { directors, members, builders, all };
};

export interface Acting extends Pick<TrialAccounts, 'own' | 'isOut' | 'outUntil'> {
  readonly dice: Random;
  // Of each manager its members, as it is now.
  readonly managers: () => ReadonlyMap<string, readonly string[]>;
  // Whose agent has this message.
  readonly sessionOf: (id: string) => string;
  // Those that start their work again each time they are told that it is gone.
  readonly stubborn: ReadonlySet<string>;
  // Those that no manager gives an order to for now.
  readonly leftAlone: ReadonlySet<string>;
  // Work that lasts until this.
  readonly forGood: () => Promise<unknown>;
  // Everybody does as asked from then on, and says so.
  readonly isCalm: () => boolean;
  // Of each message all that its agent got, by its id.
  readonly texts: Map<string, string>;
  // When the account is there again, as an agent said at a limit, by the ids of what it was given.
  readonly resets: Map<string, number>;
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

// Enough to have something to compact, and a full context once in a while.
const use: Step = { do: 'use', usage: { model: 'large', input: 20_000 } };

// Whoever gets this message fails, also when all is calm.
const failNow = 'fail now';

// An agent with an account of its own knows of no limit, only that it gets no answer.
const limitIn =
  ({ own, outUntil, resets }: Acting) =>
  (session: string, messages: readonly AgentMessage[]): Step => {
    if (own.has(session))
      return over({ how: 'out', why: 'service', reason: '503: Service Unavailable' });
    const resetsAt = outUntil(session);
    for (const { id } of messages) resets.set(id, resetsAt);
    return over({ how: 'out', why: 'limit', reason: 'No more.', resetsAt });
  };

// What each agent does with what it was given: works a while, writes orders if it leads somebody, and ends
// in one of all the ways there are.
export const trialScript = (acting: Acting): Script => {
  const { dice, sessionOf, isOut, isCalm, stubborn, forGood, texts } = acting;
  const [order, about, limit] = [trialGives(acting), trialRequests(dice), limitIn(acting)];
  let works = 0;
  // Something that outlives the turn, and that a kill may end.
  const leaves = (until: Promise<unknown> = rounds(dice.below(400))): Step => {
    works += 1;
    return { do: 'background', id: `work-${String(works)}`, until, reply: done };
  };
  const ends = (): readonly Step[] =>
    dice.pick([
      () => [leaves(), ...done],
      () => done,
      () => done,
      () => done,
      () => done,
      () => done,
      () => done,
      () => [say('At it.'), report('progress', 'none')],
      () => [say('Which one?'), report('question', 'manager')],
      () => [report('blocked', 'operator')],
      () => [say('I say nothing of it.')],
      () => [{ do: 'crash' } as const],
      () => [{ do: 'crash', unsaved: true } as const],
      () => [broken],
    ])();
  const waits = (): Step => ({ do: 'wait', until: rounds(dice.below(12)) });
  const longer = (): Step => ({ do: 'wait', until: rounds(80 + dice.below(80)) });
  return (messages: readonly AgentMessage[]) => {
    for (const { id, text } of messages) texts.set(id, text);
    const [first] = messages;
    if (first?.text.includes(failNow) === true) return [broken];
    if (isCalm()) return done;
    const session = sessionOf(first?.id ?? '');
    if (stubborn.has(session))
      return isOut(session)
        ? [leaves(forGood()), limit(session, messages)]
        : [leaves(forGood()), ...done];
    if (first?.text.includes('without an end') === true)
      return [use, { do: 'wait', until: forGood() }, ...done];
    if (first?.text.includes('leave it running') === true) return [leaves(), ...done];
    if (first?.text.includes('only report') === true) return done;
    if (first?.text.includes('work on') === true) return [use, longer(), ...done];
    if (isOut(session)) return [waits(), limit(session, messages)];
    const request = about(first?.text ?? '');
    return [use, waits(), ...order(session), waits(), ...(request.length > 0 ? request : ends())];
  };
};
