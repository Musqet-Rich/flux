import { expect, test } from 'vitest';

import { qrPath } from './qr-path.ts';

test('each run of dark modules is one bar, inside a light edge of four', () => {
  const { size, path } = qrPath([
    [true, true, false],
    [false, false, true],
    [false, false, false],
  ]);
  expect(size).toBe(11);
  expect(path).toBe('M4 4h2v1h-2zM6 5h1v1h-1z');
});
