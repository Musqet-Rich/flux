import { expect, test } from 'vitest';

import golden from './golden/push-notice.json' with { type: 'json' };
import { pushNotice } from './push-notice.ts';

test.each(golden.notices)('$name', ({ value, good }) => {
  expect(pushNotice(value)).toBe(good);
});
