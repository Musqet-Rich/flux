import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { gitIn } from '../git-in.ts';
import { freshPackages } from './fresh-packages.ts';

let root = '';

const put = (path: string): string => {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, 'x');
  return file;
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'flux3-packages-'));
  gitIn(root, 'init', '--quiet');
  put('apps/relay/package.json');
  put('packages/protocol/package.json');
});

afterEach(() => {
  rmSync(root, { recursive: true });
});

const places = ['', 'apps/relay/', 'packages/protocol/'];

test.each(places)('packages of somebody else in "%s" stop it, and stay', (place) => {
  const file = put(`${place}node_modules/tsdown/index.js`);
  expect(() => {
    freshPackages(root);
  }).toThrow('Make a new clone');
  // It is not taken for its own the next time either.
  expect(() => {
    freshPackages(root);
  }).toThrow('Make a new clone');
  expect(existsSync(file)).toBe(true);
});

test.each(places)(
  'its own in "%s" are deleted, also after an install that was cut off',
  (place) => {
    freshPackages(root);
    const file = put(`${place}node_modules/tsdown/index.js`);
    freshPackages(root);
    expect(existsSync(dirname(dirname(file)))).toBe(false);
    expect(existsSync(join(root, 'apps/relay/package.json'))).toBe(true);
  },
);

test('a link in their place is deleted, and what it leads to stays', () => {
  freshPackages(root);
  const file = put('elsewhere/x');
  symlinkSync(dirname(file), join(root, 'node_modules'));
  freshPackages(root);
  expect(existsSync(join(root, 'node_modules'))).toBe(false);
  expect(existsSync(file)).toBe(true);
});
