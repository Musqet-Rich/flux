import { expect, test } from 'vitest';

import { SecureError } from './secure-error.ts';

test('says what was wrong by its code', () => {
  const error = new SecureError('weak_key');
  expect(error).toBeInstanceOf(Error);
  expect(error).toMatchObject({ name: 'SecureError', code: 'weak_key', message: 'weak_key' });
});
