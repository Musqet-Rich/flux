import { expect, test } from 'vitest';

import { unturned } from './unturned.ts';

test('marks that turn the writing round are taken out of a label', () => {
  expect(unturned('\u202Emoc.knab//:sptth\u202C \u2066a\u2069\u200F')).toBe('moc.knab//:sptth a');
});
