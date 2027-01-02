import { expect, test } from 'vitest';

import { boxAsks } from './box-asks.ts';

test('it knows how each of its questions is asked, and how it is answered', () => {
  const methods = ['account', 'pairing', 'push', 'signin', 'terminal'].map((sort) =>
    Object.keys(boxAsks.params).filter((method) => method.startsWith(`${sort}.`)),
  );
  expect(methods.map((of) => of.length)).toEqual([1, 3, 2, 4, 4]);
  expect(Object.keys(boxAsks.results).toSorted()).toEqual(methods.flat().toSorted());
});
