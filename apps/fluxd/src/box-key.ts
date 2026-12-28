import type { KeyPair } from '@flux/protocol';
import { ids, keyPair, memberId } from '@flux/protocol';
import {
  chmodSync,
  closeSync,
  fsyncSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';

import { errorCode } from './error-code.ts';
import { StartError } from './start-error.ts';
import { syncFolder } from './sync-folder.ts';

// The permanent key of this box (3-security, 2.2), and the file it is in. Nothing here says a word
// of what the file holds, in an error either: JSON.parse would quote it.

export interface BoxKey {
  id: string;
  // Can be used, but not copied out.
  pair: KeyPair;
}

const parse = (text: string): { id: unknown; key: unknown } | undefined => {
  try {
    const data: unknown = JSON.parse(text);
    return typeof data === 'object' && data !== null && 'id' in data && 'key' in data
      ? data
      : undefined;
  } catch {
    return undefined;
  }
};

// One wrong bit in a key gives another key that works as well, and so another box. The id beside it
// shows that.
const load = async (text: string): Promise<BoxKey | undefined> => {
  const stored = parse(text);
  if (stored === undefined || !ids.isMember(stored.id) || typeof stored.key !== 'string') {
    return undefined;
  }
  try {
    const pair = await keyPair.load(new Uint8Array(Buffer.from(stored.key, 'base64url')));
    return (await memberId.fits(stored.id, pair.publicKey)) ? { id: stored.id, pair } : undefined;
  } catch {
    return undefined;
  }
};

const readText = (path: string): string | undefined => {
  try {
    const text = readFileSync(path, 'utf8');
    chmodSync(path, 0o600);
    return text;
  } catch (error) {
    // Anything else says nothing about whether there is a key.
    if (errorCode(error) === 'ENOENT') return undefined;
    throw new StartError(
      `the key of this box, ${path}, cannot be read: ${errorCode(error) ?? 'unknown error'}`,
    );
  }
};

// `undefined` only if there is no such file.
const read = async (path: string): Promise<BoxKey | undefined> => {
  const text = readText(path);
  if (text === undefined) return undefined;
  const key = await load(text);
  if (key !== undefined) return key;
  throw new StartError(
    `the key of this box, ${path}, is damaged. Put it back from a backup. fluxd makes no new one by itself, as this box would then be a stranger to all others.`,
  );
};

const write = (path: string, text: string): void => {
  const file = openSync(path, 'wx', 0o600);
  try {
    writeFileSync(file, text);
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
  syncFolder(dirname(path));
};

// Makes a key and stores it at `path`. What is there is the rest of an earlier try and goes.
const make = async (path: string): Promise<BoxKey> => {
  const made = await keyPair.make({ copyable: true });
  const id = await memberId.of(made.publicKey);
  const key = Buffer.from(await keyPair.save(made)).toString('base64url');
  try {
    rmSync(path, { force: true });
    write(path, JSON.stringify({ id, key }));
  } catch (error) {
    throw new StartError(
      `the key of this box, ${path}, cannot be stored: ${errorCode(error) ?? 'unknown error'}`,
    );
  }
  return { id, pair: await keyPair.load(new Uint8Array(Buffer.from(key, 'base64url'))) };
};

export const boxKey: { read: typeof read; make: typeof make } = { read, make };
