import type { ReleaseManifest } from '../release/read-manifest.ts';
import { releaseLimits } from '../release/release-limits.ts';
import { verifyRelease } from '../release/verify-release.ts';
import { loadBytes } from './load-bytes.ts';
import type { ReleaseSource } from './release-source.ts';

// One whose signature is good.
export interface SignedRelease {
  readonly manifest: ReleaseManifest;
  // As they came, so that they can be checked once more.
  readonly signed: { readonly manifest: Uint8Array; readonly signature: Uint8Array };
}

export interface ToAskFor {
  readonly version: string;
  readonly source: ReleaseSource;
  readonly keys: readonly string[];
  // In milliseconds, for each of the two.
  readonly within: number;
  readonly signal: AbortSignal;
}

// - `not_trusted`: there is none of this version that is signed as a release of fluxd is.
// - `unreachable`: it could not be had. Trying later may help.
export type Asked =
  | { readonly ok: true; readonly release: SignedRelease }
  | { readonly ok: false; readonly why: 'not_trusted' | 'unreachable' };

// What was signed of this very version, for whoever goes on to load its files.
export const signedRelease = async (asked: ToAskFor): Promise<Asked> => {
  const { version, source, keys, within, signal } = asked;
  const load = (name: string, max: number): ReturnType<typeof loadBytes> =>
    loadBytes({ url: `${source.files}/v${version}/${name}`, max, within, signal });
  const [manifest, signature] = await Promise.all([
    load('manifest.json', releaseLimits.manifest),
    load('manifest.json.sig', releaseLimits.signature),
  ]);
  if (!manifest.ok || !signature.ok) {
    const isAway = [manifest, signature].some((one) => !one.ok && one.why === 'unreachable');
    return { ok: false, why: isAway ? 'unreachable' : 'not_trusted' };
  }
  const signed = { manifest: manifest.bytes, signature: signature.bytes };
  const verified = verifyRelease({ ...signed, version, keys });
  if (!verified.ok) return { ok: false, why: 'not_trusted' };
  return { ok: true, release: { manifest: verified.manifest, signed } };
};
