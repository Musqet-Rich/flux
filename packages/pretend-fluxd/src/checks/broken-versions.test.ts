import type { Frame } from '@flux/protocol';
import { expect, test } from 'vitest';

import { brokenVersions } from '../../test/broken-versions.ts';
import { onPretend } from '../../test/pretend-bench.ts';
import type { Broken, Message } from '../../test/spoil.ts';
import type { Bench } from './bench.ts';
import { sharedChecks } from './shared-checks.ts';

const same = () => (message: Message) => message;

const spoil =
  ({ toBox = same, toApp = same }: Broken) =>
  (bench: Bench): Bench => {
    let lines = 0;
    return {
      ...bench,
      patience: 1000,
      open: ({ frame, closed }) => {
        const [up, down] = [toBox(lines), toApp(lines)];
        lines += 1;
        const heard = (one: Frame): void => {
          for (const next of [down(one as Message)].filter((left) => left !== undefined))
            frame(next as Frame);
        };
        const line = bench.open({ frame: heard, closed });
        const send = (message: object): void => {
          for (const next of [up(message as Message)].filter((left) => left !== undefined))
            line.send(next);
        };
        return { ...line, send };
      },
    };
  };

test.concurrent.for(brokenVersions)('a version fails at: $check', async (broken) => {
  const checks = sharedChecks.filter(({ name }) => name === broken.check);
  expect(checks).toHaveLength(1);
  const runs = checks.map(async (check) => onPretend(check, broken.options, spoil(broken)));
  await expect(Promise.all(runs)).rejects.toMatchObject({ name: 'CheckFailed' });
});

test('every check has a version that fails it, so none of them passes whatever happens', () => {
  const names = sharedChecks.map(({ name }) => name);
  const spoiled = new Set(brokenVersions.map(({ check }) => check));
  expect([...spoiled].toSorted()).toEqual(names.toSorted());
});
