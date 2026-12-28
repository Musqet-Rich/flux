import { expect, test } from 'vitest';

import { roomPath } from './room-path.ts';

const box = 'boxA-boxA_boxA-boxA_01';

test('a room is at /ws/ and its name', () => {
  expect(roomPath.of(box)).toBe(`/ws/${box}`);
  expect(roomPath.read(`/ws/${box}`)).toBe(box);
});

test('any other path names no room', () => {
  for (const path of ['', '/', '/ws/', `/ws/${box}/`, `/ws/${box}x`, `/WS/${box}`, `/ws?${box}`]) {
    expect(roomPath.read(path)).toBeUndefined();
  }
});
