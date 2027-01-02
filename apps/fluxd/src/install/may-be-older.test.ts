import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { mayBeOlder } from './may-be-older.ts';
import { placesIn } from './places-in.ts';

test('the versions that are there are named from the oldest to the newest', async () => {
  const places = placesIn(await tempFolder());
  for (const name of ['3.0.0', '3.0.0-rc.10', '3.0.0-rc.2', '3.0.0-rc.9', '10.0.0', 'other']) {
    mkdirSync(join(places.versions, name), { recursive: true });
  }
  expect(mayBeOlder(places, '3.0.0-rc.2', {})).toContain(
    'Its versions: 3.0.0-rc.2, 3.0.0-rc.9, 3.0.0-rc.10, 3.0.0, 10.0.0',
  );
});
