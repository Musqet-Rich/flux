import { generateKeyPairSync, type KeyObject } from 'node:crypto';

import { makeManifest, type ReleaseToMake } from '../src/release/make-manifest.ts';
import { signManifest } from '../src/release/sign-manifest.ts';

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

export interface TestKey {
  readonly key: KeyObject;
  // The public half as `trustedKeys` has it.
  readonly trusted: string;
}

// A key for one test, never written down.
const testKey = (): TestKey => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { key: privateKey, trusted: publicKey.export({ type: 'spki', format: 'pem' }) };
};

const files: ReadonlyMap<string, Uint8Array> = new Map([
  ['fluxd.mjs', bytesOf('console.log("fluxd");\n')],
  ['install.sh', bytesOf('#!/bin/sh\n')],
  ['licences.txt', bytesOf('A licence.\n')],
  ['starter.sh', bytesOf('#!/bin/sh\n')],
]);

const toMake: ReleaseToMake = {
  version: '3.0.0-rc.2',
  commit: '0123456789abcdef'.repeat(2) + '01234567',
  date: '2027-01-31T12:00:00Z',
  rcFormat: 1,
  node: '24.11.0',
  files,
};

export interface MadeRelease {
  readonly manifest: Uint8Array;
  readonly signature: Uint8Array;
}

const signed = (key: KeyObject, about: Partial<ReleaseToMake> = {}): MadeRelease => {
  const manifest = makeManifest({ ...toMake, ...about });
  return { manifest, signature: signManifest(manifest, key) };
};

// The same with any text for a manifest, also one that nobody should make.
const signedText = (key: KeyObject, text: string): MadeRelease => {
  const manifest = bytesOf(text);
  return { manifest, signature: signManifest(manifest, key) };
};

// Releases as a test needs them, signed with a key of its own.
export const madeRelease = { bytesOf, testKey, files, toMake, signed, signedText };
