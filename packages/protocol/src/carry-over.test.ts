import { expect, test } from 'vitest';

import { carryOver } from './carry-over.ts';
import golden from './golden/carry-over.json' with { type: 'json' };

const understands = (item: unknown): boolean => {
  const { sort } = item as { sort?: string };
  return sort !== undefined && golden.understoodSorts.includes(sort);
};

test.each(golden.intoNew)('a whole new version: $name', ({ before, after, gives }) => {
  expect(carryOver.intoNew(before, after, understands)).toEqual(gives);
});

test.each(golden.intoChanged)('only the changes: $name', ({ before, after, gives }) => {
  expect(carryOver.intoChanged(before, after)).toEqual(gives);
});

test('a long list is gone through a few times, not once for each item', () => {
  let looks = 0;
  const list = (first: string): unknown[] =>
    Array.from({ length: 2000 }, (_one, at) => ({
      get id() {
        looks += 1;
        return `${first}${at}`;
      },
    }));
  const joined = carryOver.intoNew({ l: list('a') }, { l: list('b') }, understands);
  expect((joined as { l: unknown[] }).l).toHaveLength(4000);
  expect(looks).toBeLessThan(10 * 4000);
});

test('says which list an item is in', () => {
  const paths: (readonly string[])[] = [];
  carryOver.intoNew({ a: { l: [{ id: '1' }] } }, { a: { l: [] } }, (_item, path) => {
    paths.push(path);
    return true;
  });
  expect(paths).toEqual([['a', 'l']]);
});

test('a field that is undefined is left out, not removed', () => {
  const before = { a: 1, b: 2, l: [{ id: '1', c: 3 }] };
  const after = { a: undefined, b: 3, l: [{ id: '1', c: undefined }] };
  const whole = carryOver.intoNew(before, after, understands);
  expect(JSON.stringify(whole)).toBe('{"b":3,"l":[{"id":"1","c":3}],"a":1}');
  const changed = carryOver.intoChanged(before, { a: undefined, b: 3 });
  expect(changed).toEqual({ ...before, b: 3 });
});

test('a field called __proto__ is carried as data', () => {
  const before: unknown = JSON.parse('{"a":1,"__proto__":{"admin":true}}');
  for (const after of ['{"a":2}', '{"a":2,"__proto__":{"more":1}}']) {
    const result = carryOver.intoChanged(before, JSON.parse(after)) as { admin?: boolean };
    expect(Object.keys(result).toSorted()).toEqual(['__proto__', 'a']);
    expect(result.admin).toBeUndefined();
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype);
  }
});

test('the old version is left as it was', () => {
  const before = { l: [{ id: '1', later: 1 }] };
  carryOver.intoNew(before, { l: [{ id: '1', now: 2 }] }, understands);
  expect(before).toEqual({ l: [{ id: '1', later: 1 }] });
});
