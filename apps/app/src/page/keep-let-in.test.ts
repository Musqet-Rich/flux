import { expect, test } from 'vitest';

import type { Answer, Question } from '../connection/seam.ts';
import type { Watchable } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import { keepLetIn } from './keep-let-in.ts';

const phone = 'phone'.padEnd(22, '-');
const other = 'other'.padEnd(22, '-');

const isNew = (id: string, more: object = {}): Question => ({
  is: 'new',
  member: { id, type: 'app' },
  through: undefined,
  isLeft: false,
  ...more,
});

const start = (
  ...first: Question[]
): { asked: Watchable<readonly Question[]>; answers: Answer[] } => {
  const asked = watched<readonly Question[]>(first);
  const answers: Answer[] = [];
  const answer = (one: Answer): void => {
    answers.push(one);
  };
  keepLetIn({ now: asked.now, watch: asked.watch, answer }, phone);
  return { asked, answers };
};

test('the device that was let in is kept once its record is there, and nobody else', () => {
  const { asked, answers } = start(isNew(other));
  expect(answers).toEqual([]);
  asked.set([isNew(other), isNew(phone)]);
  expect(answers).toEqual([{ is: 'keep', member: phone }]);
  // Whoever is asked about it later on is asked for another reason.
  asked.set([]);
  asked.set([isNew(phone)]);
  expect(answers).toHaveLength(1);
});

test('one that is asked about already is kept at once', () => {
  expect(start(isNew(phone)).answers).toEqual([{ is: 'keep', member: phone }]);
});

test.each([
  ['a box', isNew(phone, { member: { id: phone, type: 'full' } })],
  ['a member of a type not known here', isNew(phone, { member: { id: phone } })],
  ['one that came in through a removed one', isNew(phone, { isLeft: true })],
  ['one that is named as removed', { is: 'named', member: { id: phone, type: 'app' }, by: [] }],
] satisfies [string, Question][])('%s is still asked about', (_what, question) => {
  expect(start(question).answers).toEqual([]);
});
