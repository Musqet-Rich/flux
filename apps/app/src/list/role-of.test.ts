import { expect, test } from 'vitest';

import { roleOf } from './role-of.ts';

const none = undefined;

test('the role follows from whom a session reports to', () => {
  expect(roleOf({}, 'boss')).toBeUndefined();
  expect(roleOf({ reportsTo: null }, none)).toBeUndefined();
  expect(roleOf({ reportsTo: 'director' }, none)).toBe('Lead');
  expect(roleOf({ reportsTo: 'boss' }, 'boss')).toBe('Lead');
  expect(roleOf({ reportsTo: 'lead' }, 'boss')).toBe('Builder');
});
