// The release-signing key for scripts/sign-and-publish.mjs (ADR 0022 § 7): read once, held against
// the trusted public halves before it signs anything, and never printed. No message here carries
// what was read, or what the reader said about it.
import { spawnSync } from 'node:child_process';
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { trustedKeys } from '../apps/daemon/src/update/trusted-keys.ts';

const item = 'flux-release-signing';
const itemNotFound = 44;

// By its full path, so nothing on PATH can stand in for it. The Keychain item asks for the
// keychain password at every read, so this waits for as long as the operator takes to answer.
const fromKeychain = () => {
  const done = spawnSync('/usr/bin/security', ['find-generic-password', '-s', item, '-w'], {
    stdio: ['inherit', 'pipe', 'ignore'],
  });
  if (done.error !== undefined) throw new Error('could not run /usr/bin/security');
  if (done.status === itemNotFound) throw new Error(`the Keychain has no item ${item}`);
  if (done.status !== 0) {
    const how = done.signal ?? `status ${done.status}`;
    throw new Error(`the Keychain did not give the key: cancelled, or a wrong password (${how})`);
  }
  return done.stdout;
};

/** @param {string} path */
const fromFile = (path) => {
  try {
    return readFileSync(path);
  } catch {
    throw new Error('the --key file cannot be read');
  }
};

// `security -w` prints a secret that holds a newline (a PEM does) as one line of hex rather than
// as the bytes, so decode that form back; a secret it printed verbatim is used as it came.
/** @param {Buffer} raw */
const parse = (raw) => {
  const text = raw.toString('latin1').trim();
  const pem = /^(?:[0-9a-f]{2})+$/iu.test(text) ? Buffer.from(text, 'hex') : Buffer.from(text);
  try {
    return createPrivateKey(pem);
  } catch {
    // The parser's own words are dropped, since they are about the secret.
    throw new Error('what was read is not a private key');
  } finally {
    pem.fill(0);
  }
};

/** @param {string | import('node:crypto').KeyObject} key */
const publicHalf = (key) =>
  createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64');

/**
 * Signs `bytes` with the key from the Keychain, or from a PEM file when `path` is given, and only
 * if installed daemons trust that key.
 * @param {Uint8Array} bytes
 * @param {string | undefined} path
 */
const signWith = (bytes, path) => {
  const raw = path === undefined ? fromKeychain() : fromFile(path);
  try {
    const key = parse(raw);
    const half = publicHalf(key);
    const trusted = trustedKeys.find((pem) => publicHalf(pem) === half);
    if (trusted === undefined) throw new Error('that key is not one the daemons trust');
    const signature = sign(null, bytes, key);
    if (!verify(null, bytes, trusted, signature)) throw new Error('the signature does not verify');
    return signature;
  } finally {
    raw.fill(0);
  }
};

export const releaseKey = { signWith };
