import { expect, test } from 'vitest';

import { boxValues } from '../../test/box-values.ts';
import { madeInfo } from '../../test/made-offers.ts';
import type { Value } from '../connection/value-list.ts';
import { questionText as textFor } from './question-text.ts';

const questionText = (
  question: Parameters<typeof textFor>[0],
  values: readonly Value[] = [],
): ReturnType<typeof textFor> => textFor(question, values);

const who = (id: string, name?: string) => ({ id, type: 'full', name }) as const;

const textOf = (type?: 'app' | 'limited'): string =>
  questionText({ is: 'new', member: { id: 'x', type }, through: undefined, isLeft: false }).text;

test('says what a member is, and the start of its id if it has no name', () => {
  expect(textOf('app')).toBe(
    'A phone or browser. Keep: it can work with your sessions. Remove: it is shut out of all your computers. Keep it only if you added it yourself.',
  );
  expect(textOf('limited')).toContain('A limited computer.');
  expect(textOf()).toContain('A member.');
  const question = { is: 'new', member: who('x'), through: who('y'), isLeft: true } as const;
  expect(questionText(question)).toMatchObject({
    title: 'New member: No name (x)',
    text: expect.stringContaining(
      'added through No name (y). That one was removed, so your computers do not let',
    ),
    removes: [{ member: 'x', name: 'No name (x)', label: 'Remove' }],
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

test('the name that the operator gave stands beside its own, and the one that is meant stays the same', () => {
  const [kitchen, attic] = ['k'.repeat(22), 'a'.repeat(22)] as const;
  const values = boxValues(
    ['setting', { name: `box/${kitchen}/name`, value: 'Harbour' }],
    ['setting', { name: `box/${attic}/name`, value: 'Barn' }],
  );
  const named = { is: 'named', member: who(kitchen, 'Kitchen'), by: [who(attic)] } as const;
  const { title, text, removes } = questionText(named, values);
  expect(title).toBe(
    'No name (aaaaaa, in Flux: Barn) says that you removed Kitchen (in Flux: Harbour). Did you?',
  );
  expect(text).toContain('may be using No name (aaaaaa, in Flux: Barn).');
  expect(removes).toEqual([
    {
      member: kitchen,
      name: 'Kitchen (in Flux: Harbour)',
      label: 'Yes, I removed Kitchen (in Flux: Harbour)',
    },
    {
      member: attic,
      name: 'No name (aaaaaa, in Flux: Barn)',
      label: 'No, I do not trust No name (aaaaaa, in Flux: Barn): remove it',
    },
  ]);
  const isNew = { is: 'new', member: who('x', 'X'), through: who(attic), isLeft: false } as const;
  expect(questionText(isNew, values)).toMatchObject({
    title: 'New member: X',
    text: expect.stringContaining(', added through No name (aaaaaa, in Flux: Barn).'),
    removes: [{ member: 'x' }],
    keeps: 'x',
  });
});

test('a box that was removed cannot swap two names by the settings it wrote', () => {
  const [good, bad] = ['g'.repeat(22), 'b'.repeat(22)] as const;
  const values = boxValues(
    ['setting', { name: `box/${good}/name`, value: 'Attic' }],
    ['setting', { name: `box/${bad}/name`, value: 'Kitchen' }],
  );
  const named = { is: 'named', member: who(bad, 'Attic'), by: [who(good, 'Kitchen')] } as const;
  const { title, removes } = questionText(named, values);
  expect(title).toBe(
    'Kitchen (in Flux: Attic) says that you removed Attic (in Flux: Kitchen). Did you?',
  );
  expect(removes.map(({ label }) => label)).toEqual([
    'Yes, I removed Attic (in Flux: Kitchen)',
    'No, I do not trust Kitchen (in Flux: Attic): remove it',
  ]);
});

test('a name that only the start of the id was put to is said once', () => {
  const one = '1'.repeat(22);
  const plain = { is: 'new', member: who(one, 'Den'), through: undefined, isLeft: false } as const;
  const given = ['setting', { name: `box/${one}/name`, value: 'Den' }] as [string, object];
  expect(questionText(plain, boxValues(given)).title).toBe('New member: Den');
  // Another computer is called the same.
  const twice = boxValues(given, ['box.info', madeInfo('Den')]);
  expect(questionText(plain, twice).title).toBe('New member: Den (111111)');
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
