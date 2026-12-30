import { expect, test } from 'vitest';

import { onPretend } from '../../test/pretend-bench.ts';
import { sharedChecks } from './shared-checks.ts';

test.each(sharedChecks)('$section: $name', async (check) => {
  await expect(onPretend(check)).resolves.toBeUndefined();
});

test('each says where the design promises it', () => {
  for (const { section } of sharedChecks) {
    expect(section).toMatch(/^(?:1-log|2-messages-versions|4-session-life|6-director), [23]\.\d$/u);
  }
});
