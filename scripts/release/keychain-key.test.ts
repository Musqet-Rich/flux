import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { BuildError } from '../build-error.ts';
import { keychainKey } from './keychain-key.ts';

// Never the Keychain itself: a stand-in for its program answers with a key made for the test.

let folder = '';
let program = '';
const pem = (): string => {
  const { privateKey } = generateKeyPairSync('ed25519');
  return privateKey.export({ type: 'pkcs8', format: 'pem' });
};

const answers = async (text: string, status = 0): Promise<void> => {
  await writeFile(join(folder, 'answer'), text);
  await writeFile(
    program,
    `#!/bin/sh\necho "$*" >> '${folder}/calls'\ncat '${folder}/answer'\necho 'of the secret' >&2\nexit ${status}\n`,
  );
  await chmod(program, 0o755);
};

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'flux3-key-'));
  program = join(folder, 'stand-in');
});

afterEach(async () => {
  await rm(folder, { recursive: true });
});

const failure = (): Error => {
  try {
    keychainKey(program);
  } catch (error) {
    return error as Error;
  }
  throw new TypeError('it gave a key');
};

test('the key is read as it was put in, or as the hex that the Keychain makes of its lines', async () => {
  const text = pem();
  await answers(text);
  expect(keychainKey(program).export({ type: 'pkcs8', format: 'pem' })).toBe(text);
  await answers(`${Buffer.from(text).toString('hex')}\n`);
  expect(keychainKey(program).export({ type: 'pkcs8', format: 'pem' })).toBe(text);
  expect(await readFile(join(folder, 'calls'), 'utf8')).toBe(
    'find-generic-password -s flux-release-signing -w\n'.repeat(2),
  );
});

test('a prompt that is cancelled is said, with nothing of what was read', async () => {
  const text = pem();
  await answers(text, 128);
  const error = failure();
  expect(error).toBeInstanceOf(BuildError);
  expect(error.message).toContain('cancelled');
  expect(error.message).not.toContain(text.split('\n')[1]);
  expect(error.cause).toBeUndefined();
});

test('nothing that the program prints reaches the screen', async () => {
  await answers(pem());
  const ask = `import { keychainKey } from ${JSON.stringify(join(import.meta.dirname, 'keychain-key.ts'))};
    keychainKey(${JSON.stringify(program)});`;
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ['--input-type=module', '--eval', ask],
    { encoding: 'utf8' },
  );
  expect({ status, stdout, stderr }).toEqual({ status: 0, stdout: '', stderr: '' });
});

test('a Keychain without the item, and a Mac without the program', async () => {
  await answers('', 44);
  expect(failure().message).toContain('has no item called flux-release-signing');
  await rm(program);
  expect(failure().message).toContain('could not be started');
});

test.each(['', 'hunter2', 'deadbeef'])(
  // secrets-allow: made up
  'what is no key is not shown: %j',
  async (text) => {
    await answers(text);
    const error = failure();
    expect(error).toBeInstanceOf(BuildError);
    expect(error.message).toBe('What the Keychain gave is no key.');
    expect(error.cause).toBeUndefined();
  },
);
