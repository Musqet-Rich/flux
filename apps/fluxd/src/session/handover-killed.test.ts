// @full-writes
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { failingLog } from '../../test/failing-log.ts';
import { ended, type HandAgent, handAgent } from '../../test/hand-agent.ts';
import { mortalBox, type MortalBox } from '../../test/mortal-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { teamIn } from '../../test/team-world.ts';
import type { AgentSession } from '../agent/agent.ts';
import type { Draft, LogStore } from '../log/log-store.ts';

// What becomes of a handover that its agent did not read.

type Store = RunningBox['store'];
type Answer = ReturnType<AgentSession['send']>;

const next = `${BOX}-next`;

interface World {
  readonly hand: HandAgent;
  readonly mortal: MortalBox;
  // What the items of the new Director name as given.
  readonly named: () => unknown[];
}

const namedIn = (store: LogStore): unknown[] =>
  store
    .values('queue', next)
    .filter(({ body }) => body.status === 'given')
    .flatMap(({ body }) => body.reports ?? []);

// A session was just made the Director, after another that was given the report `old` of a Lead. Nobody
// had the report `new` yet. Its agent has read what `read` holds.
const world = async (
  around: (store: Store) => Store = (store) => store,
  more: Partial<AgentSession> = {},
  read: ReadonlySet<string> = new Set(),
): Promise<World> => {
  const hand = handAgent(more);
  const history = (): Promise<{ read: ReadonlySet<string>; doubtful: boolean }> =>
    Promise.resolve({ read, doubtful: false });
  const lives = [around];
  const mortal = await mortalBox(
    { ...hand.agent, history },
    (store) => lives.shift()?.(store) ?? store,
  );
  const { store } = mortal.box();
  const { add, direct } = teamIn(store);
  const [boss, lead] = [add('boss'), add('lead', 'director')];
  add('next');
  direct(boss);
  const report = (id: string): Draft => {
    const body = { id, kind: 'done', needs: 'none', status: `says ${id}` };
    return { kind: 'report', session: lead, term: 1, body };
  };
  const wake = { id: 'w', from: 'flux', what: 'wake', mode: 'queue', status: 'given' } as const;
  const rests = { run: 'finished', doing: 'none' } as const;
  store.append([
    report('old'),
    { kind: 'queue', session: boss, term: 1, body: { ...wake, reports: [{ id: 'old' }] } },
    report('new'),
    ...[boss, lead, next].map(
      (session) => ({ kind: 'session.state', session, term: 1, body: rests }) as const,
    ),
  ]);
  direct(next);
  return { hand, mortal, named: () => namedIn(mortal.box().store) };
};

const isNaming = (drafts: readonly Draft[]): boolean =>
  drafts.some((one) => one.kind === 'queue' && one.session === next && namesAny(one));
const namesAny = ({ body }: Draft): boolean => JSON.stringify(body).includes('"upTo":true');

const whole = /You are the Director\.[^]*> says new[^]*\[From the operator\]\n\nHello\.$/u;

test.each(['before', 'after'] as const)(
  'fluxd dies right %s it is named: nothing was sent, and all of it comes with the message again',
  async (when) => {
    const { hand, mortal, named } = await world(failingLog.deadFrom(isNaming, when));
    mortal.box().send(next, 'Hello.');
    await mortal.box().until(() => mortal.box().state(next)?.doing === 'turn');
    await mortal.killAndStart();
    expect(hand.given).toEqual([]);
    mortal.box().command('session.continue', {}, { to: next });
    await hand.gave(1);
    expect(hand.given[0]?.text).toMatch(whole);
    expect(named()).toEqual([{ id: 'new', upTo: true }]);
  },
);

test('it was sent and surely not read: it comes again, and nothing is lost', async () => {
  const { hand, mortal, named } = await world();
  mortal.box().send(next, 'Hello.');
  await hand.gave(1);
  await mortal.killAndStart();
  mortal.box().command('session.continue', {}, { to: next });
  await hand.gave(2);
  expect(hand.given[1]?.text).toMatch(whole);
  expect(named()).toEqual([{ id: 'new', upTo: true }]);
});

// Nobody knows what the agent still has of it, as with the card.
test('it was read before fluxd died: it comes again with the card, and nothing in it is new', async () => {
  const read = new Set<string>();
  const { hand, mortal, named } = await world(undefined, {}, read);
  read.add(mortal.box().send(next, 'Hello.'));
  await hand.gave(1);
  await mortal.killAndStart();
  mortal.box().send(next, 'Go on.');
  await hand.gave(2);
  expect(hand.given[1]?.text).toMatch(
    /You are the Director\.[^]*Reports here that are new to you: 0\./u,
  );
  expect(hand.given[1]?.text).not.toContain('says old');
  expect(named()).toEqual([{ id: 'new', upTo: true }]);
});

test('an agent that did not take the message: the next one gets the same', async () => {
  // The last one first.
  const left: Answer[] = ['given', 'resume-first'];
  const { hand, mortal, named } = await world(undefined, { send: () => left.pop() as Answer });
  const id = mortal.box().send(next, 'Hello.');
  await hand.gave(2);
  expect(hand.given[0]?.text).toMatch(whole);
  expect(hand.given[1]?.text).toBe(hand.given[0]?.text);
  expect(named()).toEqual([{ id: 'new', upTo: true }]);
  hand.tell({ kind: 'turn-opened', by: 'message' }, ended([id]));
  await mortal.box().turns(next, 1);
});
