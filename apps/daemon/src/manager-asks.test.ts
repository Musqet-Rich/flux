import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { managerAsksHarness as setup } from '../test/manager-asks-harness.ts';

// The manager tools' answer rules for `flux_ask` (ADR 0042 § 9); the harness drives the real
// control handler. `mgr` opened `kid`; `other` opened nothing; `own` the operator opened.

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
