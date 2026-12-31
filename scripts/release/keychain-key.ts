import { spawnSync } from 'node:child_process';
import { createPrivateKey, type KeyObject } from 'node:crypto';

import { BuildError } from '../build-error.ts';

const item = 'flux-release-signing';
const noSuchItem = 44;

const keyIn = (raw: Buffer): KeyObject => {
  // What has more than one line is printed as hex.
  const text = raw.toString('latin1').trim();
  const pem = /^(?:[\da-f]{2})+$/iu.test(text) ? Buffer.from(text, 'hex') : Buffer.from(text);
  try {
    return createPrivateKey(pem);
  } catch {
    // Without the words of the error, which are about the key.
    throw new BuildError('What the Keychain gave is no key.');
  } finally {
    pem.fill(0);
  }
};

// The key for releases from the Keychain, which asks the operator each time. `program` is
// `/usr/bin/security`: it has no default, so that nothing but the signing command can ask. The key is
// never in a file, an argument or a message.
export const keychainKey = (program: string): KeyObject => {
  const { error, status, stdout } = spawnSync(
    program,
    ['find-generic-password', '-s', item, '-w'],
    { stdio: ['inherit', 'pipe', 'ignore'] },
  );
  if (error !== undefined) throw new BuildError(`${program} could not be started.`);
  try {
    if (status === noSuchItem) throw new BuildError(`The Keychain has no item called ${item}.`);
    if (status !== 0) {
      throw new BuildError('The Keychain gave no key: cancelled, or a wrong password.');
    }
    return keyIn(stdout);
  } finally {
    stdout.fill(0);
  }
};
