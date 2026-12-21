import { expect, test } from 'vitest';

import { createManualHandlers } from './create-manual-handlers.ts';
import { manual } from './manual.ts';

test('manual.read answers the bundled manual, the text written to manual.md', async () => {
  expect(await createManualHandlers()['manual.read']()).toEqual({ markdown: manual });
});
