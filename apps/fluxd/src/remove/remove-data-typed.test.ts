import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { expect, test } from 'vitest';

import { boxedWorld } from '../../test/boxed-world.ts';
import { installedAt } from '../../test/fluxd-program.ts';
import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { onlyTemp } from '../../test/only-temp.ts';

// The installed fluxd as it is, in a home of its own, with this typed at a real terminal. It has the guard of
// `only-temp.ts` in it, and no launchctl.

test('only the whole word goes on, and without a terminal nobody is asked', async () => {
  const [installer, fluxd] = await Promise.all([
    bundled('test/install-entry.ts', version),
    bundled('src/index.ts', version),
  ]);
  expect(onlyTemp.isIn(fluxd)).toEqual(onlyTemp.names);
  // What its agents have left running is looked for by this.
  const id = randomBytes(16).toString('base64url');
  const { home, data, places, made, type } = await boxedWorld(installer, fluxd, {
    key: `{"id":"${id}"}`,
  });
  await type({ args: ['--keep-box'] });
  const { typed } = installedAt(places.starter);
  const before = made();
  // Whoever runs the tests may be an agent.
  const line = 'env -u FLUXD_SESSION -u FLUX_SESSION fluxd remove --with-data';
  const asks = 'Anything else changes nothing:';

  const piped = await typed(home, data, `echo yes | ${line}`).ended;
  expect(piped.out).toContain('Only a person at a terminal can say yes');
  expect(made()).toEqual(before);

  const other = typed(home, data, line);
  await other.until(asks);
  other.child.stdin.write('y\n');
  const { out } = await other.ended;
  expect(out).toContain(`the box in ${data}: `);
  expect(out).toContain('Nothing was changed.');
  expect(made()).toEqual(before);

  // A line that was pasted with others after it, before anybody could read the question.
  const ahead = typed(home, data, line);
  ahead.child.stdin.write('yes\nyes\n');
  await ahead.until(asks);
  ahead.child.stdin.write('no\n');
  expect((await ahead.ended).out).toContain('Nothing was changed.');
  expect(made()).toEqual(before);

  const last = typed(home, data, line);
  await last.until(asks);
  last.child.stdin.write('yes\n');
  expect((await last.ended).out).toContain(`fluxd members remove ${id}`);
  expect(existsSync(data)).toBe(false);
  expect(existsSync(places.program)).toBe(false);
}, 40_000);
