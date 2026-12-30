import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { byText } from '../../test/by-text.ts';
import { clearWorld } from '../../test/clear-world.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { rounds } from '../../test/rounds.ts';
import { runningBox } from '../../test/running-box.ts';
import { never, say } from '../../test/running-agent.ts';

const fill = (input: number) => ({ do: 'use', usage: { model: 'large', input } }) as const;

test('the next turn begins a new history, and gets nothing of the chat', async () => {
  const { box, starts, given, clear } = await clearWorld();
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(clear(session)).toBe('done');
  box.send(session, 'more');
  await box.turns(session, 2);
  const [old, next] = starts.map((start) => start.session);
  expect(starts.map(({ resume }) => resume)).toEqual([false, false]);
  expect(next).not.toBe(old);
  expect(given).toEqual(['hello', 'more']);
  // The one before stands in the name of the session, and each later one in its note.
  expect(session).toBe(`${BOX}-${String(old)}`);
  expect(box.bodies('note', session)).toEqual([
    { text: expect.stringContaining('no longer knows what is above'), history: next },
  ]);
  expect(box.bodies('msg.user', session).map(({ text }) => text)).toEqual(['hello', 'more']);
});

test('what the session holds is not known until the next turn', async () => {
  const { box, clear } = await clearWorld();
  const { session } = box.open('hello');
  await box.turns(session, 1);
  await box.until(() => box.state(session)?.context === 50_000);
  const turn = box.state(session)?.turn;
  clear(session);
  expect(box.state(session)).toMatchObject({
    context: null,
    contextCompacted: null,
    compactAt: null,
    run: 'finished',
    turn,
  });
});

test('cleared again, each history has its own id, and all of them stand in the log', async () => {
  const { box, starts, clear } = await clearWorld();
  const { session } = box.open('hello');
  await box.turns(session, 1);
  clear(session);
  box.send(session, 'more');
  await box.turns(session, 2);
  expect(clear(session)).toBe('done');
  box.send(session, 'and more');
  await box.turns(session, 3);
  const [, ...later] = starts.map((start) => start.session);
  expect(new Set(starts.map((start) => start.session)).size).toBe(3);
  expect(box.bodies('note', session).map(({ history }) => history)).toEqual(later);
});

test('with a history that has nothing in it there is nothing to clear or to compact', async () => {
  const { box, clear } = await clearWorld();
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(clear(session)).toBe('done');
  expect(clear(session)).toBe('not_possible');
  const compact = box.command('session.compact', { wanted: true }, { to: session });
  expect(box.result(compact)?.code).toBe('not_possible');
  expect(box.bodies('note', session)).toHaveLength(1);
});

test('it is refused while a turn runs, and the turn goes on', async () => {
  const reply = Promise.withResolvers<void>();
  const { box, starts, clear } = await clearWorld(() => [
    say('Yes.'),
    { do: 'wait', until: reply.promise },
  ]);
  const { session } = box.open('hello');
  await box.until(() => box.bodies('msg.agent', session).length === 1);
  expect(clear(session)).toBe('not_possible');
  reply.resolve();
  await box.turns(session, 1);
  expect(box.state(session)).not.toHaveProperty('history.id');
  expect(starts).toHaveLength(1);
});

test('it is refused while something runs in the background', async () => {
  const work = Promise.withResolvers<void>();
  const { box, clear } = await clearWorld(
    byText({ hello: [{ do: 'background', id: 'tests', until: work.promise, reply: [] }] }),
  );
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(clear(session)).toBe('not_possible');
  work.resolve();
  await box.turns(session, 2);
  await box.until(() => box.state(session)?.background === null);
  expect(clear(session)).toBe('done');
});

test('it is refused while the context is compacted', async () => {
  const { box, clear } = await clearWorld(undefined, { agent: { compact: () => never } });
  const { session } = box.open('hello');
  await box.turns(session, 1);
  box.command('session.compact', { wanted: true }, { to: session });
  await box.until(() => box.state(session)?.doing === 'compact');
  expect(clear(session)).toBe('not_possible');
});

test('with a full context, what waits runs in the new history', async () => {
  const { box, starts, clear } = await clearWorld(byText({ much: [fill(100_000)] }), {
    agent: { compactsAtMost: () => 100_000, compact: () => Promise.resolve(90_000) },
  });
  const { session } = box.open('much');
  await box.turns(session, 1);
  const waits = box.send(session, 'more');
  await box.until(() => box.state(session)?.why === 'context_full');
  expect(clear(session)).toBe('done');
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session)[1]).toMatchObject({ how: 'finished', read: [waits] });
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
  expect(starts.at(-1)?.session).toBe(box.state(session)?.history?.id);
});

test('what is held stays held', async () => {
  const { box, clear } = await clearWorld(
    byText({ hello: [say('Yes.'), { do: 'wait', until: never }] }),
  );
  const { session } = box.open('hello');
  await box.until(() => box.bodies('msg.agent', session).length === 1);
  const waits = box.send(session, 'more');
  const turn = await box.running(session);
  box.command('session.stop', { turn }, { to: session });
  await box.turns(session, 1);
  expect(clear(session)).toBe('done');
  box.sessions.look();
  await box.sessions.close();
  expect(box.queue(session)).toMatchObject([{ id: waits, status: 'held' }]);
});

test('a message that was about to get its turn in the old history gets it in the new one', async () => {
  const { box, starts, given, clear } = await clearWorld();
  const { session } = box.open('hello');
  await box.turns(session, 1);
  box.send(session, 'more');
  expect(clear(session)).toBe('done');
  await box.turns(session, 2);
  expect(given).toEqual(['hello', 'more']);
  expect(starts.map((start) => start.session)[1]).toBe(box.state(session)?.history?.id);
});

test('a size that the old agent says only after it is not written over it', async () => {
  const size = Promise.withResolvers<{ size: number; window: number }>();
  const { agent, gave, tell } = handAgent({ contextSize: () => size.promise });
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  await gave(1);
  tell({ kind: 'turn-opened', by: 'message' }, ended([id]));
  await box.turns(session, 1);
  const clear = box.command('session.clear', {}, { to: session });
  expect(box.result(clear)?.state).toBe('done');
  size.resolve({ size: 50_000, window: 200_000 });
  await rounds();
  expect(box.state(session)?.context).toBeNull();
});
