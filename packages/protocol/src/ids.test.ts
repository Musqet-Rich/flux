import { expect, test } from 'vitest';

import { ids } from './ids.ts';

const box = 'ab-_'.repeat(5) + 'AB';

test('a member id is 22 characters of base64url', () => {
  expect(ids.isMember(box)).toBe(true);
  for (const bad of ['', box.slice(1), `${box}A`, `${box.slice(1)}=`, `${box}\n`, 22]) {
    expect(ids.isMember(bad)).toBe(false);
  }
});

test('a log and a session start with the id of a box, which may hold a dash', () => {
  expect(ids.isLog(`${box}.r1`)).toBe(true);
  expect(ids.isLog(`${box}-r1`)).toBe(false);
  expect(ids.isLog(`${box}.`)).toBe(false);
  expect(ids.isSession(`${box}-r1`)).toBe(true);
  expect(ids.isSession(`${box}.r1`)).toBe(false);
  expect(ids.isSession(`${box}-${'r'.repeat(65)}`)).toBe(false);
  expect(ids.boxOf(`${box}-r1`)).toBe(box);
  expect(ids.boxOf(`${box}.r1`)).toBe(box);
});

test('any other id is short and plain', () => {
  expect(ids.isRandom('Cmd-1_x')).toBe(true);
  expect(ids.isRandom('../x')).toBe(false);
  expect(ids.isRandom('')).toBe(false);
});

test('keys and secrets have one spelling', () => {
  expect(ids.isKey('A'.repeat(43))).toBe(true);
  expect(ids.isKey(`${'A'.repeat(42)}B`)).toBe(false);
  expect(ids.isKey('A'.repeat(44))).toBe(false);
  expect(ids.isSecret('A'.repeat(22))).toBe(true);
  expect(ids.isSecret(`${'A'.repeat(21)}B`)).toBe(false);
});
