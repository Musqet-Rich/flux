// @full-writes
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { beforeEach, expect, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { membersFile } from './members-file.ts';

const program = fileURLToPath(new URL('../../test/write-list-until-killed.ts', import.meta.url));

let path = '';
beforeEach(async () => {
  path = join(await tempFolder(), 'members.db');
});

// Runs until it dies, or until it has said that this step is stored. Gives the last one it said.
const killed = async (where: string, after = Infinity): Promise<number> => {
  const child = spawn(process.execPath, [program, path, where], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const closed = once(child, 'close');
  let said = 0;
  for await (const line of createInterface({ input: child.stdout })) {
    said = Number(line);
    if (said >= after) child.kill('SIGKILL');
  }
  await closed;
  expect(child.signalCode).toBe('SIGKILL');
  return said;
};

// Which step is the last one in the file. It has to be there as a whole, and no other claims.
const lastStep = (): number => {
  const file = membersFile(path);
  const { records, claims } = file.read();
  file.close();
  const last = records.length - 1;
  expect(records.map(({ text }) => text)).toEqual(records.map((_, at) => `step ${at}`));
  expect(claims).toHaveLength(160_000);
  expect(new Set(claims.map(({ by }) => by.split('-')[0]))).toEqual(new Set([`${last}`]));
  return last;
};

// A step has 801 statements: the record, the claims of 400, and what is settled of 400.
test.each(['2', '402', '801', 'end'])(
  'killed at statement %s of a step, all of the step before is there and nothing of this one',
  async (where) => {
    expect(await killed(where)).toBe(2);
    expect(existsSync(`${path}-journal`)).toBe(true);
    expect(lastStep()).toBe(2);
  },
  30_000,
);

test('such a step is on its way into the file when it is killed', async () => {
  await killed('end');
  const half = readFileSync(path);
  expect(half.includes('3-0000')).toBe(true);
  lastStep();
  expect(readFileSync(path).equals(half)).toBe(false);
}, 30_000);

test.each([1, 4])(
  'killed at any moment after step %i, the file has whole steps only',
  async (after) => {
    const said = await killed('never', after);
    expect([said, said + 1]).toContain(lastStep());
  },
  30_000,
);
