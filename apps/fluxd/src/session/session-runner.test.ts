import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

test('a turn is written step by step, from the message to its end', async () => {
  const usage = { model: 'large', input: 10, output: 5, cost: 0.5, costIsGuess: true };
  const agent = scriptedAgent(
    byText({
      hello: [
        { do: 'tool', tool: 'Edit', input: { file_path: 'a.ts' }, output: 'ok', files: ['a.ts'] },
        { do: 'use', usage, fast: true },
        say('Done.'),
      ],
    }),
  );
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  await box.turns(session, 1);

  expect(box.written(session).slice(0, 9)).toEqual(
    [
      ['session.created', 'session.state', 'queue'],
      ['queue', 'msg.user', 'session.state'],
      ['msg.agent', 'turn.ended', 'session.state'],
    ].flat(),
  );
  const [turn] = box.bodies('turn.ended', session);
  expect(turn).toEqual({
    turn: turn?.turn,
    how: 'finished',
    reason: null,
    read: [id],
    account: 'org/operator@example.invalid/subscription',
    tools: 1,
    files: 1,
    fast: true,
    usage: [{ name: 'large', input: 10, output: 5, cost: 0.5, guess: true }],
  });
  expect(box.bodies('msg.user', session)).toEqual([
    { id, from: 'operator', text: 'hello', turn: turn?.turn },
  ]);
  expect(box.bodies('msg.agent', session)).toEqual([{ turn: turn?.turn, text: 'Done.' }]);
  expect(box.bodies('queue', session).map(({ status, turn: of }) => [status, of])).toEqual([
    ['waiting', null],
    ['given', turn?.turn],
  ]);
  expect(box.state(session)).toMatchObject({
    run: 'finished',
    why: null,
    doing: 'none',
    turn: { id: turn?.turn, openedBy: 'message', how: 'finished', ended: 1000 },
  });
  expect(box.troubles).toEqual([]);
});

test('while a turn runs the state says so, and what is live is shown', async () => {
  const go = Promise.withResolvers<void>();
  const steps = [
    { do: 'tool', tool: 'Bash', input: { command: 'ls' }, output: '', until: go.promise } as const,
    say('one'),
    say('two'),
  ];
  const box = await runningBox(scriptedAgent(byText({ hello: steps })));
  const { session } = box.open('hello');
  await box.until(() => box.live.some(({ topic }) => topic === 'tool'));
  expect(box.state(session)).toMatchObject({
    run: 'working',
    doing: 'turn',
    turn: { openedBy: 'message', how: null, ended: null },
  });
  go.resolve();
  await box.turns(session, 1);

  const turn = box.state(session)?.turn?.id;
  const tool = { session, turn, id: 'tool-1', name: 'Bash', title: 'ls' };
  expect(box.live.filter(({ topic }) => topic !== 'entries')).toEqual([
    { topic: 'tool', data: { ...tool, state: 'running' } },
    { topic: 'tool', data: { ...tool, state: 'done' } },
    // Each piece of text begins at 0 again.
    { topic: 'stream', data: { session, turn, at: 0, text: 'one' } },
    { topic: 'stream', data: { session, turn, at: 0, text: 'two' } },
  ]);
});

test('messages get a turn each, in order, and a steer goes before what waits', async () => {
  const go = Promise.withResolvers<void>();
  const box = await runningBox(
    scriptedAgent(byText({ first: [{ do: 'wait', until: go.promise }] })),
  );
  const { session, id } = box.open('first');
  await box.running(session);
  const second = box.send(session, 'second');
  const third = box.send(session, 'third');
  const steer = box.send(session, 'steer', 'steer');
  expect(box.bodies('msg.user', session)).toHaveLength(1);
  go.resolve();
  await box.turns(session, 4);
  expect(box.bodies('turn.ended', session).map(({ read }) => read)).toEqual([
    [id],
    [steer],
    [second],
    [third],
  ]);
  expect(box.bodies('msg.user', session).map(({ text }) => text)).toEqual([
    'first',
    'steer',
    'second',
    'third',
  ]);
});

test('sessions run side by side, and none waits for another', async () => {
  const go = Promise.withResolvers<void>();
  const box = await runningBox(
    scriptedAgent(byText({ slow: [{ do: 'wait', until: go.promise }], quick: [say('quick')] })),
  );
  const slow = box.open('slow').session;
  const quick = box.open('quick').session;
  await box.turns(quick, 1);
  expect(box.state(slow)?.run).toBe('working');
  expect(box.bodies('msg.agent', slow)).toEqual([]);
  go.resolve();
  await box.turns(slow, 1);
  expect(box.bodies('msg.agent', slow)).toEqual([]);
});

test('a turn the agent opens by itself is one of its own', async () => {
  const go = Promise.withResolvers<void>();
  const work = '00000000-0000-4000-8000-000000000001';
  const box = await runningBox(
    scriptedAgent(
      byText({
        hello: [{ do: 'background', id: work, until: go.promise, reply: [say('It ended.')] }],
      }),
    ),
  );
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(box.state(session)?.background).toEqual([{ id: work, title: work, since: 1000 }]);
  go.resolve();
  await box.turns(session, 2);
  const [, own] = box.bodies('turn.ended', session);
  expect(own).toMatchObject({ how: 'finished', read: [] });
  expect(box.state(session)).toMatchObject({
    background: null,
    turn: { id: own?.turn, openedBy: 'agent' },
  });
  expect(box.bodies('msg.agent', session)).toEqual([{ turn: own?.turn, text: 'It ended.' }]);
});

test('a session that ends with a question needs the person', async () => {
  const box = await runningBox(scriptedAgent(byText({ hello: [say('Which one?')] })));
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'question' });
});

test('an answer that is too long for one entry is kept whole', async () => {
  const long = 'é'.repeat(300_000);
  const box = await runningBox(scriptedAgent(byText({ hello: [say(long)] })));
  const { session } = box.open('hello');
  await box.turns(session, 1);
  const pieces = box.bodies('msg.agent', session).map(({ text }) => text);
  expect(pieces.length).toBeGreaterThan(1);
  expect(pieces.join('') === long).toBe(true);
});

test('the size of the context is noted after a turn and after it was made smaller', async () => {
  const usage = { model: 'large', input: 900, output: 100 };
  const box = await runningBox(
    scriptedAgent(
      byText({
        hello: [{ do: 'use', usage }],
        more: [{ do: 'compact', before: 1000, after: 100 }],
      }),
    ),
  );
  const { session } = box.open('hello');
  await box.until(() => typeof box.state(session)?.context === 'number');
  box.send(session, 'more');
  await box.turns(session, 2);
  expect(box.state(session)).toMatchObject({ context: 100, contextCompacted: 100 });
});
