import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { askBuiltRelay } from './ask-built-relay.ts';
import { BuildError } from './build-error.ts';
import { NoAnswer } from './release/no-answer.ts';

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'flux3-ask-'));
});

afterEach(() => rm(folder, { recursive: true }));

// A program that starts like the relay and gives this answer.
const relayThatSays = async (answer: unknown): Promise<string> => {
  const file = join(folder, 'relay.mjs');
  await writeFile(
    file,
    `import { createServer } from 'node:http';
    const server = createServer((_, response) => response.end(${JSON.stringify(JSON.stringify(answer))}));
    server.listen(Number(process.env.FLUX3_RELAY_PORT), '127.0.0.1', () => {
      console.log('flux relay listening on http://127.0.0.1:' + server.address().port);
    });`,
  );
  return file;
};

test('it gives version and commit as the relay says them', async () => {
  const release = { version: '3.0.0-rc.1', commit: 'c0ffee' };
  expect(await askBuiltRelay(await relayThatSays({ ok: true, ...release }))).toEqual(release);
  const byHand = { version: '3.0.0-dev', commit: null };
  expect(await askBuiltRelay(await relayThatSays({ ok: true, ...byHand }))).toEqual(byHand);
});

test.each([{ ok: true }, { version: '3.0.0' }, { version: 3, commit: null }, null])(
  '%j does not say which build it is',
  async (answer) => {
    const file = await relayThatSays(answer);
    await expect(askBuiltRelay(file)).rejects.toThrow(BuildError);
  },
);

test('one that is not there or does not start is said', async () => {
  await expect(askBuiltRelay(join(folder, 'none.mjs'))).rejects.toThrow('Is it built?');
});

test.each([
  ['says nothing', ''],
  ['does not answer', "console.log('flux relay listening on http://127.0.0.1:' + port);"],
])('one that %s is not waited for without an end', async (_, line) => {
  const file = join(folder, 'relay.mjs');
  await writeFile(
    file,
    `import { createServer } from 'node:http';
    const server = createServer(() => {});
    server.listen(0, '127.0.0.1', () => { const { port } = server.address(); ${line} });`,
  );
  const asked = askBuiltRelay(file, 500);
  await expect(asked).rejects.toThrow('gives no answer within 0.5 seconds');
  await expect(asked).rejects.toThrow(NoAnswer);
});
