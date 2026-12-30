import type { Report } from '@flux/protocol';
import { randomUUID } from 'node:crypto';

import type { TurnEnd } from '../src/agent/agent.ts';
import type { Script, Step } from '../src/agent/script.ts';
import { BOX } from './box-log.ts';
import { never, say } from './running-agent.ts';
import type { RunningBox } from './start-box.ts';
import { teamIn } from './team-world.ts';

export interface ManagedIn {
  // A Builder that has had nothing yet, and its Lead.
  readonly session: string;
  readonly lead: string;
  // Sends it one, as its Lead does.
  readonly order: (text: string) => string;
  // The same for each, and waits until its turn has ended.
  readonly orderAll: (...all: readonly string[]) => Promise<void>;
  // The same for one, until its agent has said something.
  readonly begin: (text: string) => Promise<void>;
  // Stops the turn that runs. Gives back what came of that so far.
  readonly stops: { readonly operator: () => string; readonly lead: () => string };
  // Those that were written, oldest first, in short: `failed manager`.
  readonly told: (box?: RunningBox) => string[];
  readonly reports: () => Report[];
}

const endsAs = (as: TurnEnd): Step => ({ do: 'end-turn', as });
const waits: Step = { do: 'wait', until: never };
// By a word in the order.
const steps: readonly (readonly [string, readonly Step[]])[] = [
  ['fail', [say('I begin.'), endsAs({ how: 'failed', why: 'other', reason: 'A_KEY=1234' })]],
  ['wait', [say('I begin.'), waits]],
];

// The script of an agent that does what the last message says. That is its last line: what stands before
// it, such as the card of its role, may have the same words.
export const obeys: Script = (messages) => {
  const text = messages.at(-1)?.text.split('\n').at(-1) ?? '';
  return steps.find(([word]) => text.includes(word))?.[1] ?? [say('It is done.')];
};

type Asks = Pick<ManagedIn, 'order' | 'stops'>;

const asksOf = (box: RunningBox, session: string, lead: string): Asks => {
  const byLead = { to: session, by: `session:${lead}`, term: 1 };
  const stop = (more: object): string => {
    const turn = box.state(session)?.turn?.id ?? '';
    const id = box.command('session.stop', { turn }, { to: session, ...more });
    return box.result(id)?.state ?? '';
  };
  return {
    order: (text) => box.command('session.send', { message: { text }, mode: 'queue' }, byLead),
    stops: { operator: () => stop({}), lead: () => stop(byLead) },
  };
};

// Puts a small team into this box.
export const managedIn = (box: RunningBox, agent = 'claude'): ManagedIn => {
  const { add } = teamIn(box.store);
  const lead = add('its lead', 'director');
  // As fluxd makes them, or some agents would not take it.
  const session = `${BOX}-${randomUUID()}`;
  const body = { agent, title: 'mine', message: { text: 'mine' }, reportsTo: lead };
  const state = { run: 'finished', doing: 'none' } as const;
  box.store.append([
    { kind: 'session.created', session, body },
    { kind: 'session.state', session, term: 1, body: state },
  ]);
  const asks = asksOf(box, session, lead);
  const orderAll = async (...all: readonly string[]): Promise<void> => {
    const [text, ...others] = all;
    if (text === undefined) return;
    const { length } = box.bodies('turn.ended', session);
    asks.order(text);
    await box.turns(session, length + 1);
    await orderAll(...others);
  };
  return {
    ...asks,
    session,
    lead,
    orderAll,
    begin: async (text) => {
      const { length } = box.bodies('msg.agent', session);
      asks.order(text);
      await box.until(() => box.bodies('msg.agent', session).length > length);
    },
    reports: () => box.bodies('report', session),
    told: (at = box) =>
      at.bodies('report', session).map(({ code, needs }) => `${String(code)} ${needs}`),
  };
};
