import type { CommandArgs } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { type CompactWorld, compactWorld } from '../../test/compact-world.ts';
import type { SignInFound } from '../agent/agent.ts';

const ask = (
  { box }: Pick<CompactWorld, 'box'>,
  session: string,
  { wanted = true, keep }: Partial<CommandArgs['session.compact']> = {},
): unknown => {
  const id = box.command('session.compact', { wanted, keep }, { to: session });
  return box.result(id);
};
const done = expect.objectContaining({ state: 'done', code: null }) as unknown;
const refused = expect.objectContaining({ state: 'refused', code: 'not_possible' }) as unknown;

const working = (until: Promise<unknown>): ReturnType<typeof byText> =>
  byText({
    hello: [{ do: 'use', usage: { model: 'large', input: 50_000 } }],
    work: [{ do: 'wait', until }],
  });

test('between turns it is done at once, whatever the size, and nothing else changes', async () => {
  const world = await compactWorld();
  const { box, compacted, notes } = world;
  const { session } = box.open('10k');
  await box.turns(session, 1);
  const before = box.state(session);
  expect(ask(world, session)).toEqual(done);
  await box.until(() => notes(session).length === 1);
  expect(notes(session)).toEqual(['The context was compacted, from 10,000 to 5,000 tokens.']);
  expect(compacted).toHaveLength(1);
  expect(box.state(session)).toMatchObject({
    turn: before?.turn,
    run: before?.run,
    doing: 'none',
    afterTurn: null,
  });
  expect(box.bodies('turn.ended', session)).toHaveLength(1);
});

test('during a turn it waits for its end, and comes before what is in the queue', async () => {
  const go = Promise.withResolvers<void>();
  const world = await compactWorld({ script: working(go.promise) });
  const { box, compacted } = world;
  const { session } = box.open('hello');
  await box.turns(session, 1);
  box.send(session, 'work');
  await box.running(session);
  // Pressed twice it is done once, with the last words.
  expect(ask(world, session, { wanted: true, keep: 'the plan' })).toEqual(done);
  expect(ask(world, session, { wanted: true, keep: 'the names' })).toEqual(done);
  expect(ask(world, session)).toEqual(done);
  expect(box.state(session)).toMatchObject({
    doing: 'turn',
    afterTurn: { compact: { keep: 'the names' }, move: null, worktree: null },
  });
  const later = box.send(session, 'more');
  expect(compacted).toEqual([]);
  go.resolve();
  await box.turns(session, 3);
  expect(compacted).toEqual([[50_000, expect.stringMatching(/dealt with\. Keep .*: the names$/u)]]);
  const kinds = box.written(session);
  expect(kinds.lastIndexOf('note')).toBeLessThan(kinds.lastIndexOf('msg.user'));
  expect(box.bodies('turn.ended', session).at(-1)?.read).toEqual([later]);
});

test('as long as it waits it can be taken back', async () => {
  const go = Promise.withResolvers<void>();
  const world = await compactWorld({ script: working(go.promise) });
  const { box, compacted } = world;
  const { session } = box.open('work');
  await box.running(session);
  expect(ask(world, session, { wanted: false })).toEqual(refused);
  ask(world, session);
  expect(ask(world, session, { wanted: false })).toEqual(done);
  expect(box.state(session)?.afterTurn).toBeNull();
  go.resolve();
  await box.turns(session, 1);
  box.sessions.look();
  await box.sessions.close();
  expect(compacted).toEqual([]);
});

test('a Stop ends it, the history stays, and what waits is held', async () => {
  const never = new Promise<number>(() => {});
  const world = await compactWorld({ compact: () => never });
  const { box, notes } = world;
  const { session } = box.open('10k');
  await box.turns(session, 1);
  const turn = String(box.state(session)?.turn?.id);
  ask(world, session);
  await box.until(() => box.state(session)?.doing === 'compact');
  // It is at it.
  expect(ask(world, session)).toEqual(refused);
  expect(ask(world, session, { wanted: false })).toEqual(refused);
  const waits = box.send(session, '10k');
  const stop = box.command('session.stop', { turn }, { to: session });
  const again = box.command('session.stop', { turn }, { to: session });
  expect(box.result(again)?.state).toBe('refused');
  await box.until(() => box.state(session)?.doing === 'none');
  expect(box.result(stop)?.state).toBe('started');
  expect(box.bodies('command.result').findLast(({ id }) => id === stop)?.state).toBe('done');
  expect(notes(session)).toEqual([
    'Compacting the context was stopped. The history stays as it was.',
  ]);
  expect(box.queue(session)).toMatchObject([{ id: waits, status: 'held' }]);
  expect(box.state(session)).toMatchObject({ context: 10_000, contextCompacted: null });
  // The turn before it was over already.
  expect(box.bodies('turn.ended', session)).toHaveLength(1);
});

test('a Stop once the agent is at it says the same, and not that it failed', async () => {
  const never = new Promise<number>(() => {});
  const world = await compactWorld({ compact: () => never });
  const { box, compacted, notes } = world;
  const { session } = box.open('10k');
  await box.turns(session, 1);
  ask(world, session);
  await vi.waitUntil(() => compacted.length === 1);
  box.command('session.stop', { turn: String(box.state(session)?.turn?.id) }, { to: session });
  await box.until(() => box.state(session)?.doing === 'none');
  expect(notes(session)).toEqual([expect.stringContaining('was stopped. The history stays')]);
});

test('nothing was said yet, so there is nothing to compact', async () => {
  const world = await compactWorld({ signIn: () => 'no answer' });
  const { box } = world;
  const { session } = box.open('hello');
  await box.until(() => box.state(session)?.why === 'no_answer');
  expect(ask(world, session)).toEqual(refused);
  expect(ask(world, `${session}-not-there`)).toEqual(refused);
});

test('a session whose person has to say who pays waits, until it is taken back', async () => {
  const account = { pays: 'subscription', email: 'operator@example.invalid' } as const;
  const known: SignInFound = { pays: 'subscription', account, others: [] };
  const answers: (SignInFound | 'no answer')[] = [known];
  const world = await compactWorld({ signIn: () => answers[0] as SignInFound | 'no answer' });
  const { box, compacted } = world;
  const { session } = box.open('10k');
  await box.turns(session, 1);
  answers.unshift('no answer');
  ask(world, session);
  await box.until(() => box.state(session)?.why === 'no_answer');
  expect(box.state(session)).toMatchObject({ run: 'needs_you', doing: 'none' });
  expect(ask(world, session, { wanted: false })).toEqual(done);
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null, afterTurn: null });
  expect(compacted).toEqual([]);
});

test('a session that is deleted meanwhile lets go of it', async () => {
  const never = new Promise<number>(() => {});
  const world = await compactWorld({ compact: () => never });
  const { box } = world;
  const { session } = box.open('10k');
  await box.turns(session, 1);
  ask(world, session);
  await box.until(() => box.state(session)?.doing === 'compact');
  box.store.append([{ kind: 'session.deleted', session, body: { deleted: true } }]);
  box.sessions.look();
  await box.until(() => box.state(session)?.doing === 'none');
  expect(box.troubles).toEqual([]);
});
