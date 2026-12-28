import { expect, test } from 'vitest';

import { roomPath } from './room-path.ts';

const box = 'boxA-boxA_boxA-boxA_01';

test('a room is at /v3/ and its name', () => {
  expect(roomPath.of(box)).toBe(`/v3/${box}`);
  expect(roomPath.read(`/v3/${box}`)).toBe(box);
});

test('any other path names no room', () => {
  for (const path of [
    '',
    '/',
    '/v3/',
    `/v3/${box}/`,
    `/v3/${box}x`,
    `/V3/${box}`,
    `/v3?${box}`,
    `/ws/${box}`,
  ]) {
    expect(roomPath.read(path)).toBeUndefined();
  }
});
