import { verify } from 'node:crypto';

import { readManifest, type ReleaseManifest } from './read-manifest.ts';
import { releaseLimits } from './release-limits.ts';
import { signedBytes } from './signed-bytes.ts';

export interface OfferedRelease {
  readonly manifest: Uint8Array;
  // The text of the signature as it was loaded: base64, and the end of the line.
  readonly signature: Uint8Array;
  // The version that was asked for. An older release under a new name is refused by it.
  readonly version: string;
  // `trustedKeys`, as PEM. A test gives its own.
  readonly keys: readonly string[];
}

export type VerifiedRelease =
  | { readonly ok: true; readonly manifest: ReleaseManifest }
  | {
      readonly ok: false;
      readonly refusal: 'too_large' | 'bad_signature' | 'malformed' | 'other_version';
    };

// The 64 bytes, if the text is exactly how they are written. Node's own reading passes over what is
// no base64.
const signatureOf = (text: Uint8Array): Uint8Array | undefined => {
  const written = Buffer.from(text).toString('latin1');
  const bytes = Buffer.from(written, 'base64');
  return bytes.length === 64 && `${bytes.toString('base64')}\n` === written ? bytes : undefined;
};

// The one way a manifest is believed (ADR 0069). The signature comes first, over the bytes as they
// came, and only then are the same bytes read. The files are held against it with `isFileOf`.
export const verifyRelease = (offered: OfferedRelease): VerifiedRelease => {
  if (
    offered.manifest.length > releaseLimits.manifest ||
    offered.signature.length > releaseLimits.signature
  ) {
    return { ok: false, refusal: 'too_large' };
  }
  const signature = signatureOf(offered.signature);
  const bytes = signedBytes(offered.manifest);
  if (signature === undefined || !offered.keys.some((key) => verify(null, bytes, key, signature))) {
    return { ok: false, refusal: 'bad_signature' };
  }
  const manifest = readManifest(offered.manifest);
  if (manifest === undefined) return { ok: false, refusal: 'malformed' };
  if (manifest.version !== offered.version) return { ok: false, refusal: 'other_version' };
  return { ok: true, manifest };
};
