import { expect, test } from 'vitest';

import { carryOver } from './carry-over.ts';
import { fields } from './fields.ts';

const box = 'boxA-boxA_boxA-boxA_01';

const never = (): boolean => false;

test('a time can be shown as a date', () => {
  expect(fields.isTime(8.64e15)).toBe(true);
  expect(fields.isTime(8.64e15 + 1)).toBe(false);
  expect(fields.isTime(-1)).toBe(false);
});

test('a repo is a remote, or a box and a folder', () => {
  expect(fields.isRepo({ remote: 'example.com/team/web' })).toBe(true);
  expect(fields.isRepo({ box, folder: '/work/web' })).toBe(true);
  expect(fields.isRepo({ folder: '/work/web' })).toBe(false);
  expect(fields.isRepo('example.com/team/web')).toBe(false);
});

test('a place is a number in a log', () => {
  expect(fields.isPlace({ log: `${box}.r`, seq: 1 })).toBe(true);
  expect(fields.isPlace({ log: `${box}.r`, seq: 0 })).toBe(false);
});

test('attachments say what they are, not what is in them', () => {
  const file = { id: 'a1', name: 'x.png', mime: 'image/png', size: 5 };
  expect(fields.isAttachments([file])).toBe(true);
  expect(fields.isAttachments(null)).toBe(true);
  expect(fields.isAttachments([{ ...file, mime: '' }])).toBe(true);
  expect(fields.isAttachments([{ ...file, size: -1 }])).toBe(false);
});

test('a repo that changes form is one repo again', () => {
  const [remote, local] = [{ remote: 'example.com/team/web' }, { box, folder: '/work/web' }];
  const toLocal = carryOver.intoNew(remote, { ...local, remote: null }, never);
  const toRemote = carryOver.intoNew(local, { ...remote, box: null, folder: null }, never);
  expect(toLocal).toEqual({ ...local, remote: null });
  expect(toRemote).toEqual({ ...remote, box: null, folder: null });
  expect([toLocal, toRemote].every((repo) => fields.isRepo(repo))).toBe(true);
  expect(fields.isRepo(carryOver.intoNew(remote, local, never))).toBe(false);
});
