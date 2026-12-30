import { expect, test } from 'vitest';

import { cardWorld, type CardWorld } from '../../test/card-world.ts';
import { ended } from '../../test/hand-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { TurnEnd } from '../agent/agent.ts';

const report = { kind: 'done', needs: 'none', status: 'All of it.' };
const missing = { kind: 'stopped', needs: 'none', code: 'no_report' };
const byOperator = { kind: 'stopped', needs: 'none', code: 'stopped' };
const error: TurnEnd = { how: 'failed', why: 'other', reason: 'made up' };

const builder = (): Promise<CardWorld> => cardWorld(({ add }) => add('its lead', 'director'));
const reports = ({ box, session }: CardWorld): object[] => box.bodies('report', session);
const asked = ({ started }: CardWorld): string | undefined => started()?.atEnd?.();
const say = ({ hand }: CardWorld, text: string): void => {
  hand.tell({ kind: 'text', text });
};
const tells = async ({ started }: CardWorld, more: object = {}): Promise<void> => {
  await started()?.tools?.call('flux_report', { ...report, ...more });
};
const idOf = ({ hand }: CardWorld, at: number): string => hand.given.at(at)?.id ?? '';
// The turn that was begun for the last message ends like this.
const ends = ({ hand }: CardWorld, end: TurnEnd): void => {
  const answered = hand.given.slice(-1).map(({ id }) => id);
  hand.tell({ kind: 'turn-ended', answered, usage: [], ...end });
};
const stop = async ({ box, session }: CardWorld, count: number): Promise<void> => {
  box.command('session.stop', { turn: box.state(session)?.turn?.id ?? '' }, { to: session });
  await box.turns(session, count);
};

test('a turn without a report is asked for one, once', async () => {
  const world = await builder();
  await world.begin('one');
  say(world, 'It is done.');
  expect(asked(world)).toContain('This turn has no report yet. Call `flux_report` now, once');
  await tells(world);
  expect(asked(world)).toBeUndefined();
  say(world, 'I have reported.');
  world.end();
  expect(reports(world)).toMatchObject([report]);
  await world.begin('two');
  await tells(world);
  expect(asked(world)).toBeUndefined();
  world.end();
  expect(reports(world)).toHaveLength(2);
});

test('one that does not answer the question is not asked again, and its last reply before it counts', async () => {
  const world = await builder();
  await world.begin('one');
  say(world, 'First.');
  say(world, 'It is done.');
  expect(asked(world)).toBeDefined();
  say(world, 'What report?');
  expect(asked(world)).toBeUndefined();
  world.end();
  expect(reports(world)).toMatchObject([{ ...missing, status: 'It is done.' }]);
  // Both replies stay in the chat, and the question before the report does not count as one.
  expect(world.box.bodies('msg.agent', world.session).at(-1)?.text).toBe('What report?');
  expect(world.box.state(world.session)).toMatchObject({ run: 'finished', why: null });
});

test('an agent that cannot be asked, such as Pi: its last reply', async () => {
  const world = await builder();
  await world.begin('one');
  say(world, 'Which one?');
  world.end();
  expect(reports(world)).toMatchObject([{ ...missing, needs: 'manager', status: 'Which one?' }]);
  expect(world.box.state(world.session)).toMatchObject({ run: 'needs_you', why: 'question' });
});

test('its report says whether it needs somebody, and not its last words', async () => {
  const world = await builder();
  await world.begin('one');
  await tells(world);
  say(world, 'All done. Anything else?');
  world.end();
  expect(world.box.state(world.session)?.run).toBe('finished');
  await world.begin('two');
  await tells(world, { kind: 'question', needs: 'manager' });
  say(world, 'I wait.');
  world.end();
  expect(world.box.state(world.session)).toMatchObject({ run: 'needs_you', why: 'question' });
  await world.begin('three');
  await tells(world, { needs: 'operator' });
  world.end();
  expect(world.box.state(world.session)).toMatchObject({ run: 'needs_you', why: 'question' });
});

test('with a steer that it has not read it is not asked, but in the turn that this opens', async () => {
  const world = await builder();
  const { hand, box, session } = world;
  await world.begin('one');
  const first = idOf(world, 0);
  say(world, 'It is done.');
  await world.steer('two');
  expect(asked(world)).toBeUndefined();
  hand.tell(ended([first]));
  expect(reports(world)).toEqual([]);
  const id = idOf(world, -1);
  hand.tell({ kind: 'turn-opened', by: 'message' }, { kind: 'message', id, state: 'read' });
  say(world, 'That too.');
  expect(asked(world)).toBeDefined();
  hand.tell(ended([id]));
  expect(reports(world)).toMatchObject([{ ...missing, status: 'That too.' }]);
  expect(box.bodies('turn.ended', session)).toHaveLength(2);
});

test('a report from before it read a steer is asked for once more, and takes in what came after', async () => {
  const world = await builder();
  await world.begin('one');
  await world.steer('also this');
  // The steer comes with the answer of the tool that it reports with.
  await tells(world, { status: 'Only the first.' });
  world.hand.tell({ kind: 'message', id: idOf(world, -1), state: 'read' });
  say(world, 'That too.');
  expect(asked(world)).toContain('You read a message after your report of this turn.');
  expect(asked(world)).toBeUndefined();
  await tells(world);
  expect(asked(world)).toBeUndefined();
  world.end();
  expect(reports(world)).toMatchObject([report]);
});

test('without a new one the report from before the steer counts', async () => {
  const world = await builder();
  await world.begin('one');
  await world.steer('also this');
  await tells(world);
  world.hand.tell({ kind: 'message', id: idOf(world, -1), state: 'read' });
  expect(asked(world)).toBeDefined();
  say(world, 'I have reported.');
  world.end();
  expect(reports(world)).toMatchObject([report]);
});

test('work for a steer that it read after the question counts, and it is not asked again', async () => {
  const world = await builder();
  await world.begin('one');
  say(world, 'It is done.');
  expect(asked(world)).toBeDefined();
  await world.steer('also this');
  world.hand.tell({ kind: 'message', id: idOf(world, -1), state: 'read' });
  say(world, 'That too.');
  expect(asked(world)).toBeUndefined();
  world.end();
  expect(reports(world)).toMatchObject([{ ...missing, status: 'That too.' }]);
});

const asksIn = (world: CardWorld): Promise<void> => tells(world, { kind: 'question' });
test.each([
  ['its last reply', say, { ...missing, needs: 'manager', status: 'Which one?' }],
  ['its report', asksIn, { kind: 'question', status: 'All of it.' }],
])('a steer that it says too late that it read leaves %s as it was', async (_, before, last) => {
  const world = await builder();
  const { hand, box, session } = world;
  await world.begin('one');
  const first = idOf(world, 0);
  await world.steer('also this');
  await before(world, 'Which one?');
  hand.tell(ended([first]), { kind: 'message', id: idOf(world, -1), state: 'read' });
  expect(box.bodies('turn.ended', session)).toHaveLength(2);
  expect(reports(world)).toMatchObject([last]);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'question' });
});

test.each<[string, TurnEnd, object, object[]]>([
  ['was stopped by Flux gives no report', { how: 'stopped' }, { run: 'finished', why: null }, []],
  [
    'failed gives one, once nothing goes on by itself',
    error,
    { run: 'needs_you', why: 'failed' },
    [{ code: 'failed', needs: 'manager' }],
  ],
])(
  'a turn that %s, with a steer that it says too late that it read',
  async (_, end, state, last) => {
    const world = await builder();
    const { hand, box, session } = world;
    await world.begin('one');
    await world.steer('also this');
    say(world, 'Which one?');
    hand.tell({ kind: 'turn-ended', answered: [idOf(world, 0)], usage: [], ...end });
    expect(box.state(session)).toMatchObject(state);
    expect(reports(world)).toEqual([]);
    hand.tell({ kind: 'message', id: idOf(world, -1), state: 'read' });
    expect(box.bodies('turn.ended', session)).toHaveLength(2);
    expect(reports(world)).toMatchObject(last);
    expect(box.state(session)).toMatchObject(state);
  },
);

test('what it did for such a steer after the question is in the report that is still owed', async () => {
  const world = await builder();
  await world.begin('one');
  say(world, 'It is done.');
  expect(asked(world)).toBeDefined();
  await world.steer('also this');
  say(world, 'That too.');
  world.hand.tell(ended([idOf(world, 0)]));
  expect(reports(world)).toEqual([]);
  world.hand.tell({ kind: 'message', id: idOf(world, -1), state: 'read' });
  expect(reports(world)).toMatchObject([{ ...missing, status: 'That too.' }]);
});

test('nor do two such steers, one after the other', async () => {
  const world = await builder();
  await world.begin('one');
  await world.steer('also this');
  await world.steer('and this');
  await tells(world);
  world.hand.tell(ended([idOf(world, 0)]));
  for (const { id } of world.hand.given.slice(1)) {
    world.hand.tell({ kind: 'message', id, state: 'read' });
  }
  expect(world.box.bodies('turn.ended', world.session)).toHaveLength(3);
  expect(reports(world)).toMatchObject([report]);
});

test('what it left running keeps nobody from asking, nor does a turn that it opened itself', async () => {
  const world = await builder();
  await world.begin('one');
  world.hand.tell({ kind: 'background', work: [{ id: 'b1', description: 'a server' }] });
  expect(asked(world)).toBeDefined();
  world.end();
  world.hand.tell({ kind: 'background', work: [] }, { kind: 'turn-opened', by: 'agent' });
  say(world, 'The server has ended.');
  expect(asked(world)).toBeDefined();
  world.hand.tell(ended([]));
  expect(reports(world)).toMatchObject([missing, { status: 'The server has ended.' }]);
});

test.each<[string, (world: CardWorld) => unknown]>([
  ['before it is asked', reports],
  ['after it was asked', asked],
  ['after it reported', tells],
])('a Stop %s: no question from then on, and nothing of the agent is kept', async (_, before) => {
  const world = await builder();
  await world.begin('one');
  say(world, 'I begin.');
  await before(world);
  const stopping = stop(world, 1);
  expect(asked(world)).toBeUndefined();
  await stopping;
  expect(asked(world)).toBeUndefined();
  expect(world.box.bodies('turn.ended', world.session)).toMatchObject([{ how: 'stopped' }]);
  expect(reports(world)).toMatchObject([byOperator]);
});

test('a turn that ends by itself before a Stop reaches it: its own report counts, or the Stop', async () => {
  const world = await builder();
  await world.begin('one');
  say(world, 'It is done.');
  const stopping = stop(world, 1);
  world.end();
  await stopping;
  expect(world.box.bodies('turn.ended', world.session)).toMatchObject([{ how: 'finished' }]);
  expect(reports(world)).toMatchObject([byOperator]);
  await world.begin('two');
  await tells(world);
  const again = stop(world, 2);
  world.end();
  await again;
  expect(reports(world)).toMatchObject([byOperator, report]);
});

test('only a turn that failed with the question shows beside the failure what it had done', async () => {
  const world = await builder();
  await world.begin('one');
  say(world, 'I begin.');
  await tells(world);
  ends(world, error);
  expect(reports(world)).toMatchObject([{ code: 'failed' }]);
  await world.begin('two');
  say(world, 'It is done.');
  expect(asked(world)).toBeDefined();
  ends(world, error);
  const turn = world.box.state(world.session)?.turn;
  expect(turn?.how).toBe('failed');
  expect(reports(world)).toMatchObject([
    { code: 'failed' },
    { ...missing, status: 'It is done.', turn: turn?.id },
  ]);
  expect(world.box.state(world.session)).toMatchObject({ run: 'needs_you', why: 'failed' });
});

test('a report goes with fluxd if that ends before the turn does', async () => {
  const world = await builder();
  await world.begin('one');
  await tells(world);
  await world.box.sessions.close();
  const { hand, box, session } = world;
  const next = await runningBox(hand.agent, { in: box.folder });
  next.sessions.look();
  await next.until(() => next.bodies('turn.ended', session).length > 0);
  expect(next.bodies('turn.ended', session)).toMatchObject([{ how: 'cut' }]);
  expect(next.bodies('report', session)).toEqual([]);
});
