import { expect, test } from 'vitest';

import golden from '../golden/secure.json' with { type: 'json' };
import { ids } from '../ids.ts';
import { commitment } from './commitment.ts';

test.each(golden.handshakes)('frozen: $name', async (example) => {
  const { commit } = JSON.parse(example['opening, secrets-allow']) as { commit: string };
  expect(await commitment.of(example.reveal)).toBe(commit);
  expect(await commitment.fits(commit, example.reveal)).toBe(true);
});

test('every value is new, and fits no other commitment', async () => {
  const [one, two] = [commitment.make(), commitment.make()];
  expect(ids.isKey(one)).toBe(true);
  expect(one).not.toBe(two);
  expect(await commitment.fits(await commitment.of(one), two)).toBe(false);
});

test.each(['', '!', 'AAAA'])('%o is nothing that can be revealed', async (reveal) => {
  expect(await commitment.fits(await commitment.of(commitment.make()), reveal)).toBe(false);
});
