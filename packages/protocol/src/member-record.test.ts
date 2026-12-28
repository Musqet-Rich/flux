import { expect, test } from 'vitest';

import golden from './golden/member-record.json' with { type: 'json' };
import { limits } from './limits.ts';
import { memberRecord } from './member-record.ts';

test.each(golden.records)('$name', ({ text, reads }) => {
  expect(memberRecord(text)).toEqual(reads);
});

test('has a size limit', () => {
  const text = JSON.stringify({ kind: 'x', pad: 'x'.repeat(limits.memberRecord) });
  expect(memberRecord(text)).toEqual({ ok: false, refusal: 'too_long' });
});
