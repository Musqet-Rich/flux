import { expect, test } from 'vitest';

import { questionText } from './question-text.ts';

const who = (id: string, name?: string) => ({ id, type: 'full', name }) as const;

const textOf = (type?: 'app' | 'limited'): string =>
  questionText({ is: 'new', member: { id: 'x', type }, through: undefined, isLeft: false }).text;

test('says what a member is, and by its id if it has no name', () => {
  expect(textOf('app')).toBe('A phone or browser. Keep it only if you added it yourself.');
  expect(textOf('limited')).toContain('A limited computer.');
  expect(textOf()).toContain('A member.');
  const question = { is: 'new', member: who('x'), through: who('y'), isLeft: true } as const;
  expect(questionText(question)).toMatchObject({
    title: 'New member: x',
    text: expect.stringContaining('added through y. That one was removed, so nobody serves'),
    removes: [{ member: 'x', label: 'x' }],
    keeps: 'x',
  });
});

test('of many that name one, three are shown', () => {
  const by = ['a', 'b', 'c', 'd'].map((id) => who(id, id.toUpperCase()));
  const { text, removes, keeps } = questionText({ is: 'named', member: who('x', 'X'), by });
  expect(text).toContain('A, B, C say so.');
  expect(removes.map(({ label }) => label)).toEqual(['X', 'A', 'B', 'C']);
  expect(keeps).toBeUndefined();
});
