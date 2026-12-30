import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { byText } from '../../test/by-text.ts';
import { compactWorld } from '../../test/compact-world.ts';
import { signIns } from '../../test/sign-ins.ts';
import { say } from '../../test/running-agent.ts';
import { ask, worktreeWorld } from '../../test/worktree-world.ts';
import { sessionLog } from './session-log.ts';

const { pick } = signIns;

// An agent whose tests run on after its first turn, and that opens one by itself once they pass.
const withTests = async (compact: () => Promise<number>, most = 1_000_000) => {
  const work = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<void>();
  const script = byText({
    hello: [
      { do: 'use', usage: { model: 'large', input: 50_000 } },
      {
        do: 'background',
        id: 'tests',
        until: work.promise,
        reply: [
          { do: 'say', text: 'They pass.' },
          { do: 'wait', until: reply.promise },
        ],
      },
    ],
  });
  const world = await compactWorld({ compact, script, compactsAtMost: () => most });
  const { session } = world.box.open('hello');
  await world.box.turns(session, 1);
  world.box.command('session.compact', { wanted: true }, { to: session });
  await world.box.until(() => world.box.state(session)?.doing === 'compact');
  return { ...world, session, pass: work.resolve, finish: reply.resolve };
};

test('a turn that the agent opens while it compacts goes on, and is not cut off', async () => {
  const begun = Promise.withResolvers<void>();
  const size = Promise.withResolvers<number>();
  const { box, session, pass, finish } = await withTests(() => {
    begun.resolve();
    return size.promise;
  });
  await begun.promise;
  pass();
  await box.running(session);
  size.resolve(5000);
  await box.until(() => box.state(session)?.contextCompacted === 5000);
  expect(box.state(session)).toMatchObject({
    doing: 'turn',
    run: 'working',
    turn: { openedBy: 'agent' },
  });
  finish();
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session)[1]).toMatchObject({ how: 'finished' });
});

test('that its context is full then does not end that turn, nor is said of it', async () => {
  const begun = Promise.withResolvers<void>();
  const size = Promise.withResolvers<number>();
  const { box, notes, session, pass, finish } = await withTests(() => {
    begun.resolve();
    return size.promise;
  }, 10_000);
  await begun.promise;
  pass();
  await box.running(session);
  size.resolve(5000);
  await box.until(() => box.state(session)?.contextCompacted === 5000);
  expect(box.state(session)).toMatchObject({ doing: 'turn', run: 'working', why: null });
  expect(notes(session)).toEqual([expect.stringContaining('from 50,000 to 5,000')]);
  finish();
  await box.turns(session, 2);
});

test('its worktree stays while it compacts, also once a turn in between is over', async () => {
  const begun = Promise.withResolvers<void>();
  const { box, session, pass, finish } = await withTests(() => {
    begun.resolve();
    return new Promise<number>(() => {});
  });
  await begun.promise;
  pass();
  finish();
  await box.turns(session, 2);
  const log = sessionLog({ box: BOX, log: box.store, now: () => 1000 }, session);
  box.store.append([log.change({ folder: '/a/worktree', branch: 'topic' })]);
  expect(box.state(session)).toMatchObject({ doing: 'none', background: null });
  const id = box.command('worktree.remove', {}, { to: session });
  expect(box.result(id)?.state).toBe('refused');
});

test('if the agent opens one before it could begin, it is done after that turn', async () => {
  const { box, compacted, notes, session, pass, finish } = await withTests(() =>
    Promise.resolve(5000),
  );
  pass();
  await box.running(session);
  await box.until(() => box.state(session)?.afterTurn?.compact !== undefined);
  expect(compacted).toEqual([]);
  finish();
  await box.until(() => box.state(session)?.contextCompacted === 5000);
  expect(box.bodies('turn.ended', session)).toHaveLength(2);
  expect(notes(session)).not.toContainEqual(expect.stringContaining('could not'));
});

test('one who is not to pay any more does not pay for the rest of it', async () => {
  const never = new Promise<number>(() => {});
  const { box, notes } = await compactWorld({ compact: () => never });
  const { session } = box.open('250k');
  await box.turns(session, 1);
  const waits = box.send(session, '10k');
  await box.until(() => box.state(session)?.doing === 'compact');
  pick(box, 'another account');
  box.sessions.look();
  await box.until(() => box.state(session)?.run === 'needs_you');
  expect(notes(session)).toEqual([expect.stringContaining('could not be compacted')]);
  expect(box.state(session)).toMatchObject({ doing: 'none', context: 250_000 });
  expect(box.queue(session)).toMatchObject([{ id: waits, status: 'waiting' }]);
});

test('a worktree that waits as well comes first, and what was asked for stays', async () => {
  const asks = Promise.withResolvers<void>();
  const { box, asked, made } = await worktreeWorld([
    { do: 'use', usage: { model: 'large', input: 50_000 } },
    ask,
    say('asked'),
    { do: 'wait', until: asks.promise },
  ]);
  const { session } = box.open('go');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  box.command('session.compact', { wanted: true, keep: 'the plan' }, { to: session });
  asks.resolve();
  await box.until(() => asked.length === 1);
  expect(box.state(session)?.afterTurn).toMatchObject({ compact: { keep: 'the plan' } });
  made('/a/worktree');
  await box.until(() => box.state(session)?.contextCompacted === 5000);
  expect(box.state(session)).toMatchObject({ folder: '/a/worktree', afterTurn: null });
});
