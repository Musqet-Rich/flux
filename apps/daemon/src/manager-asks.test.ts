import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { Answer } from './create-ask-registry.ts';
import { createAskRegistry } from './create-ask-registry.ts';
import { createControlHandler } from './create-control-handler.ts';
import { createEventLog } from './create-event-log.ts';
import { createSessionStore } from './create-session-store.ts';
import type { SessionRecord } from './create-session-store.ts';
import type { SessionSupervisor } from './create-session-supervisor.ts';
import { openDatabase } from './open-database.ts';

// The manager tools' side of `flux_ask` (ADR 0042 § 9), driven through the real control handler:
// a session asks with `flux_ask` exactly as an agent would, and a manager lists, reads, sends to
// and answers it. `mgr` opened `kid`; `other` is a manager that opened nothing; `own` is a session
// the operator opened.

const base = {
  title: 't',
  repo: '/r',
  branch: 'b',
  base: 'HEAD',
  harness: 'claude' as const,
};

const unused = (): Promise<never> => Promise.reject(new Error('unused'));

const fakeSupervisor =
  (sends: string[]) =>
  (record: SessionRecord): SessionSupervisor => ({
    send: (text) => {
      sends.push(`${record.session}: ${text}`);
      return Promise.resolve(1);
    },
    waiting: () => {},
    interrupt: () => {},
    close: () => Promise.resolve(),
    kill: () => {},
    state: () => 'idle',
  });

const setup = () => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  sessions.create({ ...base, session: 'mgr', worktree: '/w/mgr', manager: true });
  sessions.create({ ...base, session: 'other', worktree: '/w/other', manager: true });
  sessions.create({ ...base, session: 'kid', worktree: '/w/kid', opener: 'mgr' });
  sessions.create({ ...base, session: 'own', worktree: '/w/own' });
  const asks = createAskRegistry();
  const sends: string[] = [];
  const emitted: FluxEvent[] = [];
  const handle = createControlHandler({
    log,
    sessions,
    asks,
    attachments: { offer: unused, remove: () => Promise.resolve(), markSent: () => {} },
    supervisor: fakeSupervisor(sends),
    emit: (event) => {
      emitted.push(event);
    },
    pairingUrl: () => 'u',
    revokeDevice: () => Promise.resolve(),
    openSession: unused,
    archiveSession: () => Promise.resolve(),
    clearSession: () => Promise.resolve({ seq: 1 }),
    getAgents: () => [],
  });
  // The session asks as its agent would; resolves with what the agent is told.
  const ask = (session: string, question: string, options?: string[]) => {
    const answered = handle({
      type: 'ask',
      session,
      question,
      ...(options === undefined ? {} : { options }),
    }) as Promise<Answer>;
    const askId = asks.openFor(session).at(-1)?.askId ?? '';
    return { askId, answered };
  };
  return { handle, log, sessions, asks, sends, emitted, ask };
};

const types = (emitted: FluxEvent[], session: string): string[] =>
  emitted.filter((e) => e.session === session).map((e) => e.type);

test('the opener answers: the agent gets it, logged as from a device naming the manager', async () => {
  const { handle, asks, emitted, ask } = setup();
  const { askId, answered } = ask('kid', 'Deploy now?', ['yes', 'no']);
  const result = await handle({
    type: 'session.answer',
    session: 'mgr',
    target: 'kid',
    askId,
    answer: 'yes',
  });
  expect(result).toEqual({ answered: askId });
  expect(await answered).toEqual({ answer: 'yes', by: 'device', manager: 'mgr' });
  expect(asks.pending()).toEqual([]);
  // The answer first, then who gave it, both on the asking session's log.
  expect(types(emitted, 'kid')).toEqual(['ask', 'ask.answered', 'manager.answered']);
  expect(emitted.at(-2)?.payload).toEqual({ askId, answer: 'yes', by: 'device', manager: 'mgr' });
  expect(emitted.at(-1)?.payload).toEqual({
    actor: 'mgr',
    target: 'kid',
    askId,
    detail: 'yes',
  });
});

test('a late answer gets already_answered, whoever settled the ask first', async () => {
  const { handle, asks, ask } = setup();
  const first = ask('kid', 'Which branch?');
  await handle({
    type: 'session.answer',
    session: 'mgr',
    target: 'kid',
    askId: first.askId,
    answer: 'main',
  });
  await first.answered;
  await expect(
    handle({
      type: 'session.answer',
      session: 'mgr',
      target: 'kid',
      askId: first.askId,
      answer: 'x',
    }),
  ).rejects.toThrow(/^already_answered: .* answered by manager mgr/u);
  // The operator answered from a device first.
  const second = ask('kid', 'Again?');
  asks.answer(second.askId, 'no');
  await second.answered;
  await expect(
    handle({
      type: 'session.answer',
      session: 'mgr',
      target: 'kid',
      askId: second.askId,
      answer: 'x',
    }),
  ).rejects.toThrow(/already_answered: .* answered by the operator/u);
  // The agent stopped waiting.
  const third = ask('kid', 'Still there?');
  asks.abort(third.askId);
  await third.answered;
  await expect(
    handle({
      type: 'session.answer',
      session: 'mgr',
      target: 'kid',
      askId: third.askId,
      answer: 'x',
    }),
  ).rejects.toThrow(/already_answered: .* aborted/u);
});

test('an ask that timed out is already_answered too', async () => {
  const { handle, log } = setup();
  log.append('kid', { type: 'ask', payload: { askId: 'old', question: 'q', timeoutAt: 't' } });
  log.append('kid', { type: 'ask.answered', payload: { askId: 'old', answer: '', by: 'timeout' } });
  await expect(
    handle({ type: 'session.answer', session: 'mgr', target: 'kid', askId: 'old', answer: 'x' }),
  ).rejects.toThrow(/already_answered: .* settled by its timeout/u);
});

test('an ask the session never asked, or another session asked, is not found', async () => {
  const { handle, asks, ask } = setup();
  await expect(
    handle({ type: 'session.answer', session: 'mgr', target: 'kid', askId: 'nope', answer: 'x' }),
  ).rejects.toThrow(/no ask nope on session kid/u);
  const elsewhere = ask('own', 'Mine?');
  await expect(
    handle({
      type: 'session.answer',
      session: 'mgr',
      target: 'kid',
      askId: elsewhere.askId,
      answer: 'x',
    }),
  ).rejects.toThrow(/is not on session kid/u);
  expect(asks.pending()).toEqual([elsewhere.askId]);
  asks.close();
});

test('a manager may answer only sessions it opened', async () => {
  const { handle, asks, emitted, ask } = setup();
  const kid = ask('kid', 'Ship?');
  const own = ask('own', 'Ship?');
  await expect(
    handle({
      type: 'session.answer',
      session: 'other',
      target: 'kid',
      askId: kid.askId,
      answer: 'y',
    }),
  ).rejects.toThrow(/you did not open session kid.*tell the operator/u);
  await expect(
    handle({
      type: 'session.answer',
      session: 'mgr',
      target: 'own',
      askId: own.askId,
      answer: 'y',
    }),
  ).rejects.toThrow(/you did not open session own/u);
  expect(asks.pending()).toEqual([kid.askId, own.askId]);
  expect(emitted.filter((e) => e.type === 'manager.answered')).toEqual([]);
  asks.close();
});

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
  const result = (await handle({ type: 'sessions.list', session: 'other' })) as {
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

test('a manager cannot answer its own ask', async () => {
  const { handle, asks, ask } = setup();
  const { askId } = ask('mgr', 'Me?');
  await expect(
    handle({ type: 'session.answer', session: 'mgr', target: 'mgr', askId, answer: 'y' }),
  ).rejects.toThrow(/cannot target its own session/u);
  asks.close();
});

// A daemon restart settles a dangling ask as aborted (ADR 0017), but a log cut short before that
// row holds an ask with no answer at all: it is not pending, so it is reported as settled.
test('an ask whose answer was lost to a restart is already_answered, as settled', async () => {
  const { handle, log } = setup();
  log.append('kid', { type: 'ask', payload: { askId: 'lost', question: 'q', timeoutAt: 't' } });
  await expect(
    handle({ type: 'session.answer', session: 'mgr', target: 'kid', askId: 'lost', answer: 'x' }),
  ).rejects.toThrow(/^already_answered: ask lost was already settled$/u);
});

test('an answer to an archived or unknown session is refused', async () => {
  const { handle, sessions, emitted } = setup();
  sessions.setArchived('kid', true);
  await expect(
    handle({ type: 'session.answer', session: 'mgr', target: 'kid', askId: 'a', answer: 'x' }),
  ).rejects.toMatchObject({ code: 'bad_params', message: 'session kid is archived' });
  await expect(
    handle({ type: 'session.answer', session: 'mgr', target: 'ghost', askId: 'a', answer: 'x' }),
  ).rejects.toMatchObject({ code: 'not_found', message: 'no session ghost' });
  expect(emitted).toEqual([]);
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
