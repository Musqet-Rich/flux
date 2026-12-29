import { expect, test } from 'vitest';

import { questionText } from './question-text.ts';

const who = (id: string, name?: string) => ({ id, type: 'full', name }) as const;

const textOf = (type?: 'app' | 'limited'): string =>
  questionText({ is: 'new', member: { id: 'x', type }, through: undefined, isLeft: false }).text;

test('says what a member is, and by its id if it has no name', () => {
  expect(textOf('app')).toBe(
    'A phone or browser. Keep: it can work with your sessions. Remove: it is shut out of all your computers. Keep it only if you added it yourself.',
  );
  expect(textOf('limited')).toContain('A limited computer.');
  expect(textOf()).toContain('A member.');
  const question = { is: 'new', member: who('x'), through: who('y'), isLeft: true } as const;
  expect(questionText(question)).toMatchObject({
    title: 'New member: x',
    text: expect.stringContaining(
      'added through y. That one was removed, so your computers do not let',
    ),
    removes: [{ member: 'x', name: 'x', label: 'Remove' }],
    keeps: 'x',
  });
});

test('of one that is named, each answer says what it does and to whom', () => {
  const question = { is: 'named', member: who('x', 'X'), by: [who('a', 'A')] } as const;
  const { title, text, removes, keeps } = questionText(question);
  expect(title).toBe('A says that you removed X. Did you?');
  expect(text).toContain(
    'If you did, X is shut out of all your computers. If you did not, somebody',
  );
  expect(text).toContain('may be using A. Until you answer, Flux does not use X,');
  expect(removes).toEqual([
    { member: 'x', name: 'X', label: 'Yes, I removed X' },
    { member: 'a', name: 'A', label: 'No, I do not trust A: remove it' },
  ]);
  expect(keeps).toBeUndefined();
});

test('of many that name one, three are shown', () => {
  const by = ['a', 'b', 'c', 'd'].map((id) => who(id, id.toUpperCase()));
  const { title, text, removes } = questionText({ is: 'named', member: who('x', 'X'), by });
  expect(title).toBe('A, B, C say that you removed X. Did you?');
  expect(text).toContain('may be using one of them.');
  expect(removes.map(({ member }) => member)).toEqual(['x', 'a', 'b', 'c']);
});

test('if only its own word is left, that is said, without a hole in the text', () => {
  const { title, text, removes } = questionText({ is: 'named', member: who('x', 'X'), by: [] });
  expect(title).toBe('X itself says that you removed it. Did you?');
  expect(text).toContain('If you did not, run fluxd members on your computers');
  expect(text).not.toContain('somebody else');
  expect(removes.map(({ label }) => label)).toEqual(['Yes, I removed X']);
});
