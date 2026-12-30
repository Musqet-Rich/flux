// @full-writes
import { expect, test } from 'vitest';

import { tempFolder } from '../test/temp-folder.ts';
import { troubledStart } from '../test/troubled-start.ts';

// Every step on the disk of a first start, the log too, of adding a member and of removing one. In one file, so
// that only a few programs run at a time.
const upTo = (last: number): number[] => Array.from({ length: last }, (_, at) => at + 1);
const kills = upTo(39);
const fulls = upTo(33);

test.concurrent.for(kills)(
  'killed at step %i on the disk, it starts again',
  { timeout: 20_000 },
  async (step, { onTestFinished }) => {
    const { signal, untrue } = await troubledStart(await tempFolder(onTestFinished), step, 'kill');
    expect(signal).toBe('SIGKILL');
    expect(untrue).toEqual([]);
  },
);

test.concurrent.for(fulls)(
  'disk full from step %i on: it says so, and starts when there is room',
  { timeout: 20_000 },
  async (step, { onTestFinished }) => {
    const folder = await tempFolder(onTestFinished);
    const { signal, lines, untrue } = await troubledStart(folder, step, 'full');
    expect(signal).toBeNull();
    // At a start it is one sentence for the operator, and not a stack.
    expect(lines[0]).toMatch(/^(?:error StartError: .*|[\w-]{22})$/u);
    expect(lines.at(-1)).toMatch(
      /^error (?:StartError|NotStoredError): .*(?:ENOSPC|disk is full|error 13)/u,
    );
    expect(untrue).toEqual([]);
  },
);

test.each([
  ['kill', kills.length + 1],
  ['full', fulls.length + 1],
] as const)('those were all the steps: %s', async (trouble, step) => {
  const { signal, lines } = await troubledStart(await tempFolder(), step, trouble);
  expect(signal).toBeNull();
  expect(lines.slice(1)).toEqual(['added', 'removed']);
});
