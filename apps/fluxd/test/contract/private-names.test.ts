import { readdir, readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';

import { privateNames } from './private-names.ts';

const fixtures = new URL('../fixtures/claude/', import.meta.url);

test('the time zone of the box is private, unless it is that of all', () => {
  expect(privateNames('Area/City')).toContain('Area/City');
  expect(privateNames('UTC')).toHaveLength(3);
  expect(privateNames('Etc/UTC')).toHaveLength(3);
  expect(privateNames().slice(0, 3)).toEqual(privateNames('UTC'));
});

test('no recording names a time zone', async () => {
  const names = await readdir(fixtures);
  const texts = await Promise.all(names.map((name) => readFile(new URL(name, fixtures), 'utf8')));
  const zones = Intl.supportedValuesOf('timeZone').filter((zone) => zone.includes('/'));
  expect(texts.length).toBeGreaterThan(0);
  expect(zones.filter((zone) => texts.some((text) => text.includes(zone)))).toEqual([]);
});
