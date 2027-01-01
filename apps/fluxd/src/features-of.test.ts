import type { MemberType } from '@flux/protocol';
import { expect, test } from 'vitest';

import { featuresOf } from './features-of.ts';
import type { Member } from './members/standings.ts';

const as = (type: MemberType): readonly string[] =>
  featuresOf({ all: () => [{ id: 'box', type } as Member] }, 'box');

test('a limited box does not say that it can open the Director, as it cannot choose one', () => {
  expect(as('full').filter((name) => !as('limited').includes(name))).toEqual(['open-director']);
});

test.each<MemberType>(['full', 'limited'])(
  'a %s box says that it keeps a name by the operator',
  (type) => {
    expect(as(type)).toContain('rename');
  },
);
