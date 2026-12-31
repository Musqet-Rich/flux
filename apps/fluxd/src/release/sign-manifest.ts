import { type KeyObject, sign } from 'node:crypto';

import { ReleaseError } from './release-error.ts';
import { signedBytes } from './signed-bytes.ts';

// The text of the signature, as it is published beside the manifest. Never part of a running fluxd:
// a person signs, with a key that no build and no session can reach (ADR 0069).
export const signManifest = (manifest: Uint8Array, key: KeyObject): Uint8Array => {
  // Another sort of key would sign too, and no box would take it.
  if (key.asymmetricKeyType !== 'ed25519') throw new ReleaseError('the key is no Ed25519 key');
  const signature = sign(null, signedBytes(manifest), key);
  return new TextEncoder().encode(`${signature.toString('base64')}\n`);
};
