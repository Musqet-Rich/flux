import { expect, test } from 'vitest';

import { cardWorld } from '../../test/card-world.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { teamIn, type TeamWorld } from '../../test/team-world.ts';
import { forgetfulAgent } from '../../test/watched-agent.ts';
import type { AgentHistory } from '../agent/agent.ts';

type Team = Omit<TeamWorld, 'log'>;

const toDirector = (team: Team): string => {
  team.direct(team.add('boss'));
  return 'director';
};
const toLead = (team: Team): string => team.add('its lead', toDirector(team));
const isDirector = 'You are the Director.';
const again = 'Your context was just compacted. Read your notes in `';
// The history of an agent that has read this message.
const hasRead = (id: unknown) => (): Promise<AgentHistory> =>
  Promise.resolve({ read: new Set([String(id)]), doubtful: false });
const hasCard = (text: string): boolean => text.includes('It is your role in this session');

test('an ordinary session gets what it always got', async () => {
  const { say, steer, begin, asks, notes, box, session } = await cardWorld();
  expect(await say('one')).toBe('one');
  expect(await begin('two')).toBe('two');
  expect(await steer('three')).toBe('three');
  expect(asks()).toBe('');
  expect(notes()).toEqual([]);
  expect(box.state(session)?.card).toBeUndefined();
});

test.each([
  ['lead', toDirector, 'You are a Lead. You report to the Director, "boss".'],
  ['builder', toLead, 'You report to the Lead "its lead".'],
] as const)('a %s gets its card once, above the message', async (role, reportsTo, words) => {
  const { say, notes, box, session } = await cardWorld(reportsTo);
  const first = await say('one');
  expect(first).toMatch(/^\[From the operator\]\n\nThis is from Flux\./u);
  expect(first).toContain(words);
  expect(first.endsWith('\n\nThe message for you now:\n\none')).toBe(true);
  expect(await say('two')).toBe('[From the operator]\n\ntwo');
  expect(box.state(session)?.card?.role).toBe(role);
  // It always was that, so the chat has no word of it.
  expect(notes()).toEqual([]);
});

test('one that becomes the Director, and is replaced, is told with the next message', async () => {
  const { say, direct, add, session, notes } = await cardWorld();
  await say('one');
  direct(session);
  expect(await say('two')).toContain(isDirector);
  direct(add('other'));
  const last = await say('three');
  expect(last).toMatch(/^This is from Flux\. You have no role in a team any more[^]*\n\nthree$/u);
  expect(last).toContain('you give no orders');
  expect(await say('four')).toBe('four');
  direct(session);
  direct(null);
  expect(await say('five')).toBe('five');
  expect(notes()).toEqual([
    'The agent was told that it is the Director now.',
    'The agent was told that it has no role in a team any more.',
  ]);
});

test('a Director that is given the card again is no news for the chat', async () => {
  const { say, begin, compacted, end, direct, session, notes } = await cardWorld();
  await say('one');
  direct(session);
  await begin('two');
  compacted(5000);
  end();
  expect(await say('three')).toContain(isDirector);
  expect(notes().filter((text) => text.includes('the Director now'))).toHaveLength(1);
});

test('a manager with another title, or none, gives the card again', async () => {
  const { say, title, direct, box, notes } = await cardWorld(toDirector);
  await say('one');
  const [boss = ''] = box.store.values('session.created').map(({ session = '' }) => session);
  title(boss, 'The new boss');
  expect(await say('two')).toContain('the Director, "The new boss".');
  direct(null);
  expect(await say('three')).toContain('There is none at the moment');
  expect(await say('four')).toBe('[From the operator]\n\nfour');
  expect(notes()).toEqual([]);
});

test('a command of the operator goes as it is, and the card with the message after it', async () => {
  const { say } = await cardWorld(toDirector);
  expect(await say('/review')).toBe('/review');
  expect(hasCard(await say('two'))).toBe(true);
});

test('compacted in the middle of a turn: the card at once, before the instructions, and not twice', async () => {
  const { say, begin, asks, compacted, end, set } = await cardWorld(toDirector);
  set('Be brief.');
  const first = await begin('one');
  expect(first.indexOf('You are a Lead')).toBeLessThan(first.indexOf('Be brief.'));
  expect(first).not.toContain(again);
  const words = asks();
  expect(words).toMatch(/^This is from Flux\. It is your role/u);
  expect(words).toContain(again);
  expect(words.indexOf(again)).toBeLessThan(words.indexOf('Be brief.'));
  compacted(5000);
  end();
  expect(await say('two')).toBe('[From the operator]\n\ntwo');
});

test('compacted without an answer, as by an agent that does not ask: with the next message', async () => {
  const { say, begin, compacted, end } = await cardWorld(toDirector);
  await begin('one');
  compacted(5000);
  end();
  const next = await say('two');
  expect(hasCard(next)).toBe(true);
  expect(next).toContain(again);
  expect(await say('three')).toBe('[From the operator]\n\nthree');
});

test('a Builder has no notes to read again', async () => {
  const { begin, asks } = await cardWorld(toLead);
  await begin('one');
  expect(hasCard(asks())).toBe(true);
  expect(asks()).not.toContain('Read your notes');
});

test('both do not fit: the card at once, and the instructions with the next message', async () => {
  const { say, begin, asks, compacted, end, set } = await cardWorld(toDirector);
  set('x'.repeat(9000));
  await begin('one');
  const words = asks();
  expect(hasCard(words)).toBe(true);
  expect(words).not.toContain('<instructions>');
  compacted(5000);
  end();
  const next = await say('two');
  expect(next).toContain('<instructions>');
  expect(hasCard(next)).toBe(false);
});

test('a role that changes in a turn, and then a compact: it hears of the new one', async () => {
  const { say, begin, asks, compacted, end, direct, add, session, notes } = await cardWorld();
  direct(session);
  await begin('one');
  direct(add('other'));
  // That it has none any more can wait for the next message.
  expect(asks()).toBe('');
  compacted(5000);
  end();
  expect(await say('two')).toContain('You have no role in a team any more');
  expect(await say('three')).toBe('three');
  expect(notes()).toHaveLength(2);
});

test('after a clear it has the card again, and the chat no word of it', async () => {
  const { say, box, session } = await cardWorld(toDirector);
  await say('one');
  box.command('session.clear', {}, { to: session });
  const next = await say('two');
  expect(hasCard(next)).toBe(true);
  expect(next).not.toContain(again);
  expect(await say('three')).toBe('[From the operator]\n\nthree');
  expect(box.bodies('note', session).filter(({ text }) => text.includes('told'))).toEqual([]);
});

test('another fluxd knows what the agent has', async () => {
  const { say, box, session } = await cardWorld(toDirector);
  await say('one');
  await box.sessions.close();
  const hand = handAgent();
  const history = hasRead(box.state(session)?.card?.message);
  const now = await runningBox({ ...hand.agent, history }, { in: box.folder });
  const id = now.send(session, 'two');
  await hand.gave(1);
  hand.tell({ kind: 'turn-opened', by: 'message' }, ended([id]));
  expect(hand.given[0]?.text).toBe('[From the operator]\n\ntwo');
});

test('one that was cut by the end of fluxd gets the card again, as it may have compacted since', async () => {
  const { begin, box, session } = await cardWorld(toDirector);
  await begin('one');
  await box.sessions.close();
  const hand = handAgent();
  const history = hasRead(box.state(session)?.card?.message);
  const now = await runningBox({ ...hand.agent, history }, { in: box.folder });
  now.sessions.look();
  await hand.gave(1);
  // It carries on.
  expect(hand.given[0]?.text).toMatch(/^\[From Flux\]\n\nThis is from Flux\. It is your role/u);
});

test('with its history gone it reads the chat, by who said it, below its card', async () => {
  const texts: string[] = [];
  const { agent, forget } = forgetfulAgent((messages) => {
    texts.push(...messages.map(({ text }) => text));
    return [{ do: 'say', text: 'Hi.' }];
  });
  const box = await runningBox(agent);
  const team = teamIn(box.store);
  const session = team.add('mine', toLead(team));
  box.store.append([
    { kind: 'session.state', session, term: 1, body: { run: 'finished', doing: 'none' } },
  ]);
  box.send(session, 'one');
  await box.turns(session, 1);
  const reportsTo = box.store.values('session.created', session)[0]?.body.reportsTo;
  const by = { to: session, by: `session:${String(reportsTo)}`, term: 1 };
  box.command('session.send', { message: { text: 'two' }, mode: 'queue' }, by);
  await box.turns(session, 2);
  await box.sessions.close();
  forget();
  const now = await runningBox(agent, { in: box.folder });
  now.send(session, 'three');
  await now.turns(session, 3);
  const last = texts.at(-1);
  expect(last).toMatch(
    /^\[From the operator\]\n\nThis is from Flux\. It is your role[^]*<chat>[^]*\n\nthree$/u,
  );
  expect(last).toContain(
    '\n\nThe operator:\n> one\n\nYou:\n> Hi.\n\nYour Lead, "its lead":\n> two\n\n',
  );
});
