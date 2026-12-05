import { expect, test } from 'vitest';

import { managerAsksHarness as setup } from '../test/manager-asks-harness.ts';

// What a manager sees of open and settled asks (ADR 0042 § 9): list, read, digest, and the
// refused send. The harness drives the real control handler.

test('a send to a session with an open ask is refused for every manager, naming the ask', async () => {
  const { handle, asks, sends, emitted, ask } = setup();
  const { askId } = ask('kid', 'Which database?');
  await expect(
    handle({ type: 'session.send', session: 'mgr', target: 'kid', text: 'carry on' }),
  ).rejects.toThrow(new RegExp(`waiting on an answer to ask ${askId}.*flux_session_answer`, 'u'));
  await expect(
    handle({ type: 'session.send', session: 'other', target: 'kid', text: 'carry on' }),
  ).rejects.toThrow(new RegExp(`ask ${askId}.*you may not answer it: tell the operator`, 'u'));
  // A bare `/clear` is a send too.
  await expect(
    handle({ type: 'session.send', session: 'mgr', target: 'kid', text: '/clear' }),
  ).rejects.toThrow(/waiting on an answer/u);
  expect(sends).toEqual([]);
  expect(emitted.filter((e) => e.type === 'manager.acted')).toEqual([]);
  // Once it is answered, sends go through again.
  asks.answer(askId, 'postgres');
  await handle({ type: 'session.send', session: 'mgr', target: 'kid', text: 'carry on' });
  expect(sends).toEqual(['kid: carry on']);
});

test('the list shows each session open asks, with options', async () => {
  const { handle, asks, ask } = setup();
  const { askId } = ask('kid', 'Deploy?', ['yes', 'no']);
  const result = (await handle({ type: 'sessions.list', session: 'other', all: true })) as {
    sessions: { session: string; asks: unknown[] }[];
  };
  expect(result.sessions.find((s) => s.session === 'kid')?.asks).toEqual([
    { askId, question: 'Deploy?', options: ['yes', 'no'] },
  ]);
  expect(result.sessions.find((s) => s.session === 'own')?.asks).toEqual([]);
  asks.close();
});

test('the read ends with the open asks in full, and says who may answer', async () => {
  const { handle, asks, ask } = setup();
  const long = `Pick one. ${'context '.repeat(30)}end`;
  const first = ask('kid', long, ['a', 'b']);
  const second = ask('kid', 'And this?');
  const mine = (await handle({ type: 'session.read', session: 'mgr', target: 'kid' })) as {
    digest: string;
  };
  expect(mine.digest).toContain(
    `waiting on answers (you opened this session, so answer with flux_session_answer):\nask ${first.askId}: ${long}\noptions: a | b\nask ${second.askId}: And this?`,
  );
  const theirs = (await handle({ type: 'session.read', session: 'other', target: 'kid' })) as {
    digest: string;
  };
  expect(theirs.digest).toContain('you did not open this session, so tell the operator');
  asks.answer(second.askId, 'x');
  const one = (await handle({ type: 'session.read', session: 'mgr', target: 'kid' })) as {
    digest: string;
  };
  expect(one.digest).toContain('waiting on an answer (');
  asks.close();
  const none = (await handle({ type: 'session.read', session: 'mgr', target: 'kid' })) as {
    digest: string;
  };
  expect(none.digest).not.toContain('waiting on');
});

// The read digest says an ask was answered and by whom, so a manager reading later can tell.
test('the read digest shows each settled ask and who settled it', async () => {
  const { handle, asks, ask } = setup();
  const first = ask('kid', 'Deploy?');
  await handle({
    type: 'session.answer',
    session: 'mgr',
    target: 'kid',
    askId: first.askId,
    answer: 'yes',
  });
  await first.answered;
  const second = ask('kid', 'Region?');
  asks.answer(second.askId, 'eu');
  await second.answered;
  const third = ask('kid', 'Still there?');
  asks.abort(third.askId);
  await third.answered;
  const read = (await handle({ type: 'session.read', session: 'mgr', target: 'kid' })) as {
    digest: string;
  };
  expect(read.digest).toContain(
    [
      'ask: Deploy?',
      'ask answered by manager mgr: yes',
      `manager mgr answered ask ${first.askId}: yes`,
      'ask: Region?',
      'ask answered by the operator: eu',
      'ask: Still there?',
      'ask aborted',
    ].join('\n'),
  );
});
