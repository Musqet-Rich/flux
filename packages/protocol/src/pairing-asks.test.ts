import { expect, test } from 'vitest';

import { pairingAsks } from './pairing-asks.ts';

test('an answer that lacks something is none, least of all one without a yes or a no', () => {
  const answer = { pairing: 'p1', question: 'q1', same: true };
  const isAnswer = pairingAsks.params['pairing.answer'];
  expect(isAnswer(answer)).toBe(true);
  expect(isAnswer({ ...answer, same: undefined })).toBe(false);
  expect(isAnswer({ ...answer, question: undefined })).toBe(false);
  expect(isAnswer({ ...answer, pairing: undefined })).toBe(false);
});

test('a question that lacks its digits is none', () => {
  const question = { id: 'q1', member: 'newA-newA_newA-newA_01', digits: '012345', type: 'app' };
  const asks = { pairing: 'p1', state: 'asks', question };
  expect(pairingAsks.isNews(asks)).toBe(true);
  expect(pairingAsks.isNews({ ...asks, question: { ...question, digits: undefined } })).toBe(false);
});
