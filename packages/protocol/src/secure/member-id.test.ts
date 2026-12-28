import { expect, test } from 'vitest';

import golden from '../golden/host-proof.json' with { type: 'json' };
import { ids } from '../ids.ts';
import { memberId } from './member-id.ts';

// The two of the golden file.
const key = 'hSDwCYkwp1R0i33ctD73Wg2_Og0mOBr066SpjqqbTmo'; // secrets-allow
const id = 'MAyclgO5Kks57TlYv5JAEU';
const otherKey = '3p7bfXt9wbTTW2HC7OQ1Nz-DQ8hbeGdNrfx-FG-IK08'; // secrets-allow

test.each(golden.examples)('the id of a key: $name', async ({ hostKey, room }) => {
  expect(await memberId.of(hostKey)).toBe(room);
  expect(ids.isMember(room)).toBe(true);
  expect(await memberId.fits(room, hostKey)).toBe(true);
});

test('an id does not fit another key', async () => {
  expect(await memberId.fits(id, otherKey)).toBe(false);
});

test.each(['', 'short', `${key}A`, `${key.slice(0, -1)}!`])(
  '%o is no key and has no id',
  async (text) => {
    await expect(memberId.of(text)).rejects.toMatchObject({ code: 'bad_key' });
    expect(await memberId.fits(id, text)).toBe(false);
  },
);
