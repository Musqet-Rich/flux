import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { unitFile } from '../apps/fluxd/src/service/unit-file.ts';

// What the guide says of the service on Linux, where some things are still typed by hand.

const guide = readFileSync(join(import.meta.dirname, '../docs/guide.md'), 'utf8');

test.each([
  `| The service, on Linux             | \`${unitFile.pathIn('~')}\` |`,
  `\`systemctl --user disable --now ${unitFile.unit}\``,
  '**Before `fluxd remove` type `fluxd service remove`.**',
  'Where it is a service on Linux, type `fluxd service remove` first',
  '**After `fluxd update --back` type `fluxd service install`.**',
  'there is no `/bin/systemctl`',
  'it has no ssh agent of your desktop',
])('the guide says: %s', (words) => {
  expect(guide).toContain(words);
});
