import type { Script } from '../src/agent/script.ts';
import type { SignInFound, TurnEnd } from '../src/agent/agent.ts';
import { AgentUnusableError } from '../src/agent/agent-unusable-error.ts';
import { type GivingWorld, givingWorld, second } from './giving-world.ts';
import { rounds } from './rounds.ts';
import { say } from './running-agent.ts';
import { signIns } from './sign-ins.ts';

export interface WholeTeam extends GivingWorld {
  // A Director, two Leads and the Builders of each, in the order of their ids.
  readonly all: readonly string[];
  readonly leads: readonly [string, string];
  readonly buildersOf: (lead: string) => string[];
  // Each of these gets a word of the operator, and is in the middle of a turn then.
  readonly work: (sessions: readonly string[]) => Promise<void>;
  // All turns that run end like this.
  readonly endAll: (as: TurnEnd) => void;
  // What the box finds from now on.
  readonly finds: (found: SignInFound | AgentUnusableError) => void;
  // How often these were told to carry on.
  readonly carried: (session: string) => number;
  // How many of them were told so, at each look of so many, five seconds apart.
  readonly inTime: (sessions: readonly string[], looks: number) => Promise<number[]>;
}

const builders = ['one', 'two'];

// An agent that is told to `work` does so until the test ends its turn, and one that gets anything else is
// done at once.
const untilTold = (): { script: Script; endAll: (as: TurnEnd) => void } => {
  let working = Promise.withResolvers<void>();
  let how: TurnEnd = { how: 'finished' };
  const end = {
    do: 'end-turn',
    get as(): TurnEnd {
      return how;
    },
  } as const;
  return {
    script: (messages) =>
      messages.at(-1)?.text.endsWith('work') === true
        ? [say('I begin.'), { do: 'wait', until: working.promise }, end]
        : [say('It is done.')],
    endAll: (as) => {
      how = as;
      working.resolve();
      working = Promise.withResolvers<void>();
    },
  };
};

// Which agent each of them uses. That named `pi` has an account of its own.
interface Uses {
  readonly leads?: 'claude' | 'pi';
  readonly builders?: 'claude' | 'pi';
  // How many Builders each Lead has, two if nothing else is said.
  readonly each?: 1 | 2;
}

// The Builders of each Lead, by the id of that one.
const buildersFor = (
  { add }: GivingWorld,
  leads: readonly string[],
  uses: Uses,
): Map<string, string[]> =>
  new Map(
    leads.map((lead, at) => [
      lead,
      builders
        .slice(0, uses.each)
        .map((name) => add(`${'kq'.charAt(at)} ${name}`, lead, uses.builders)),
    ]),
  );

// A whole team at one box, and at one account if nothing else is said.
export const wholeTeam = async (uses: Uses = {}): Promise<WholeTeam> => {
  let found: SignInFound | AgentUnusableError = signIns.subscription;
  const signIn = (): SignInFound => {
    if (found instanceof AgentUnusableError) throw found;
    return found;
  };
  const { script, endAll } = untilTold();
  const world = await givingWorld({ script, signIn });
  const { add, state, box, boss, pass } = world;
  const leads = [
    add('a lead', 'director', uses.leads),
    add('z lead', 'director', uses.leads),
  ] as const;
  const under = buildersFor(world, leads, uses);
  const all = [boss, ...leads, ...[...under.values()].flat()].toSorted();
  for (const one of all) state(one);
  const carried = (session: string): number =>
    box()
      .bodies('msg.user', session)
      .filter(({ from, text }) => from === 'flux' && text.includes('look before you run it again'))
      .length;
  const inTime = async (sessions: readonly string[], looks: number): Promise<number[]> => {
    if (looks === 0) return [];
    await rounds(40);
    const count = sessions.filter((one) => carried(one) > 0).length;
    pass(5 * second);
    return [count, ...(await inTime(sessions, looks - 1))];
  };
  return {
    ...world,
    all,
    leads,
    buildersOf: (lead) => under.get(lead) ?? [],
    carried,
    inTime,
    finds: (next) => {
      found = next;
    },
    work: async (sessions) => {
      for (const one of sessions) box().send(one, 'work');
      await box().until(() => sessions.every((one) => box().bodies('msg.agent', one).length > 0));
    },
    endAll,
  };
};
