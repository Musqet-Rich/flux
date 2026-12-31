// @full-writes
import { attachmentLimits } from '@flux/protocol';
import { expect, test } from 'vitest';

import { aFile, partOf } from '../../test/a-file.ts';
import { answersWorld } from '../../test/answers-world.ts';
import { freeRoom } from '../../test/free-room.ts';
import { logs } from '../log/test/logs.ts';

const { part } = attachmentLimits;

test('an app sends a file in parts, and any app can have it once it is whole', async () => {
  const { greeted } = await answersWorld();
  const [app, other] = [greeted(), greeted()];
  const file = aFile(Buffer.alloc(part + 3, 'abc'));
  const asked = { sort: 'attachment' as const, id: file.named.id, from: 0 };
  expect(app.refusal('detail.get', asked)).toBe('not_found');
  expect(app.parts('attachment.put', partOf(file))).toEqual([{ has: part }]);
  expect(other.refusal('detail.get', asked)).toBe('not_found');
  expect(app.parts('attachment.put', partOf(file, part))).toEqual([{ has: part + 3 }]);
  const data = [0, part].flatMap((from) => other.parts('detail.get', { ...asked, from }));
  const bytes = data.map((one) => Buffer.from(one.data, 'base64url'));
  expect(Buffer.concat(bytes).equals(file.bytes)).toBe(true);
  expect(data.map(({ size }) => size)).toEqual([part + 3, part + 3]);
});

test('the largest part fits in what one frame can have', () => {
  expect(part * (4 / 3)).toBeLessThan(256 * 1024);
});

test('a file that this box cannot take is refused with the reason', async () => {
  const { greeted, warnings } = await answersWorld();
  const app = greeted();
  const file = aFile('abc', 'private name');
  const tooLarge = { ...partOf(file), size: attachmentLimits.file + 1 };
  expect(app.refusal('attachment.put', tooLarge)).toBe('bad_request');
  freeRoom(1000);
  expect(app.refusal('attachment.put', partOf(file))).toBe('disk_full');
  expect(warnings.join('')).not.toContain('private name');
});

test('a file is no part of the log', async () => {
  const { store, greeted } = await answersWorld();
  const before = store.last(store.log);
  greeted().parts('attachment.put', partOf(aFile('abc')));
  expect(logs.bodies(store.after(store.log, before))).toEqual([]);
});

test('a box sends no files as an app does', async () => {
  const { app } = await answersWorld();
  const box = app({ type: 'full' });
  box.hello();
  expect(box.refusal('attachment.put', partOf(aFile('abc')))).toBe('unsupported');
});
