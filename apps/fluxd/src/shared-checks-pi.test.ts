import { expect, test } from 'vitest';

import { checkWith } from '../test/check-with.ts';
import { piOnBench } from '../test/pi-on-bench.ts';

// The same checks as in `shared-checks.test.ts`, with all that Flux has for Pi and a program that
// stands in for it. In a file of its own, as those run side by side.
test.each(checkWith.allFor('pi'))(
  '$section: $name',
  async (check) => {
    const done = checkWith.run(check, 'pi', await piOnBench());
    await expect(done).resolves.toBeUndefined();
  },
  checkWith.atMost,
);
