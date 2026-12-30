import { expect, test } from 'vitest';

import { nearNames } from './near-names.ts';

test.each([
  ['web', ['a/web', 'a/web-app', 'a/api'], ['a/web', 'a/web-app']],
  ['web-app', ['a/web', 'a/web-apq'], ['a/web', 'a/web-apq']],
  ['pretocol', ['a/protocols', 'a/protocol'], ['a/protocol', 'a/protocols']],
  ['x', ['a/xylophone', 'a/y'], ['a/y']],
  ['', ['a/web', 'b'], ['b']],
])('those like "%s"', (wanted, names, near) => {
  expect(nearNames(wanted, names)).toEqual(near);
});

test('five at most, by the last part alone, and a very long one takes no time', () => {
  const names = Array.from({ length: 9 }, (_, at) => `web/app-${String(at)}`);
  expect(nearNames('app', names)).toEqual(names.slice(0, 5));
  expect(nearNames('web', names)).toEqual([]);
  expect(nearNames('y'.repeat(1_000_000), names)).toEqual([]);
});
