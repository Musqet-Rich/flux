import { expect, test } from 'vitest';

import golden from './golden/repo-names.json' with { type: 'json' };
import { repoName } from './repo-name.ts';

const nameOf = (address: string): string | null => {
  const found = repoName.read(address);
  return (found && repoName.write(found)) ?? null;
};

test.each(golden.addresses)('$address', ({ address, name, ssh }) => {
  expect(nameOf(address)).toBe(name);
  expect(repoName.read(address)?.isSsh).toBe(ssh);
});

test('every name that comes out of an address is one', () => {
  const names = golden.addresses.map(({ name }) => name).filter((name) => name !== null);
  expect(names.filter((name) => !repoName.isName(name))).toEqual([]);
});

test.each(golden.notNames)('%j is no name', (name) => {
  expect(repoName.isName(name)).toBe(false);
});

test('a name has at most as many letters as a field for it takes', () => {
  expect(repoName.isName(`example.com/${'a'.repeat(988)}`)).toBe(true);
  expect(repoName.isName(`example.com/${'a'.repeat(989)}`)).toBe(false);
  expect(nameOf(`https://example.com/${'a'.repeat(5000)}`)).toBeNull();
});

test('a long run of the same letter takes no time', () => {
  for (const part of ['/', '.', '.git', 'a/', '-', '@']) {
    expect(repoName.isName(`example.com/${part.repeat(1000)}:`)).toBe(false);
  }
});

test('names are the same in any capitals', () => {
  expect(repoName.isSame('example.com/Team/Web', 'example.com/team/web')).toBe(true);
  expect(repoName.isSame('example.com/team/web', 'example.com/team/web2')).toBe(false);
});

test('a host that stands for another is written like any other', () => {
  expect(repoName.write({ host: 'Example.com', path: 'team/web' })).toBe('example.com/team/web');
  expect(repoName.write({ host: '-oProxyCommand=x', path: 'team/web' })).toBeUndefined();
});
