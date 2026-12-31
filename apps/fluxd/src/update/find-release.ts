import type { ReleaseManifest } from '../release/read-manifest.ts';
import { releaseLimits } from '../release/release-limits.ts';
import type { ReleaseVersion } from '../release/release-version.ts';
import { releaseVersion } from '../release/release-version.ts';
import { trustedKeys } from '../release/trusted-keys.ts';
import { verifyRelease } from '../release/verify-release.ts';
import { listVersions } from './list-versions.ts';
import type { Loaded } from './load-bytes.ts';
import { loadBytes } from './load-bytes.ts';
import type { ReleaseSource } from './release-source.ts';
import { releaseSource } from './release-source.ts';
import type { UpdateLimits } from './update-limits.ts';
import { updateLimits } from './update-limits.ts';

// Only a test gives these.
export interface FromElsewhere {
  readonly source?: ReleaseSource;
  readonly keys?: readonly string[];
  readonly limits?: Partial<UpdateLimits>;
}

export interface ToFind extends FromElsewhere {
  // The version that runs here.
  readonly running: string;
  // The highest one that this box has ever taken, also if it went back since. Nothing if it is not known.
  readonly highest: ReleaseVersion | undefined;
  readonly signal: AbortSignal;
}

// One whose signature is good, and that this box may go on to.
export interface FoundRelease {
  readonly manifest: ReleaseManifest;
  // As they came, so that they can be checked once more.
  readonly signed: { readonly manifest: Uint8Array; readonly signature: Uint8Array };
}

// - `newerNotTrusted`: something that calls itself newer still was passed over, as it is not signed as a
//   release of fluxd is. Which one it says it is, nobody has signed.
// - `none`: the list has nothing newer.
// - `not_for_this_box`: there is, and `says` is why this box does not go on to it, for the person. It has
//   no word in it that is not signed.
// - `not_trusted`: something calls itself newer, and it is not signed as a release of fluxd is.
// - `unreachable`: the list or a manifest could not be had. Trying later may help.
export type Finding =
  | { readonly ok: true; readonly release: FoundRelease; readonly newerNotTrusted: boolean }
  | { readonly ok: false; readonly why: 'none' | 'not_trusted' | 'unreachable' }
  | { readonly ok: false; readonly why: 'not_for_this_box'; readonly says: string };

interface Asking {
  readonly running: string;
  readonly keys: readonly string[];
  // Loads a file of a release.
  readonly load: (version: string, name: string, max: number) => Promise<Loaded>;
}

const look = async (version: string, { running, keys, load }: Asking): Promise<Finding> => {
  const [manifest, signature] = await Promise.all([
    load(version, 'manifest.json', releaseLimits.manifest),
    load(version, 'manifest.json.sig', releaseLimits.signature),
  ]);
  if (!manifest.ok || !signature.ok) {
    const isAway = [manifest, signature].some((one) => !one.ok && one.why === 'unreachable');
    return { ok: false, why: isAway ? 'unreachable' : 'not_trusted' };
  }
  const signed = { manifest: manifest.bytes, signature: signature.bytes };
  const verified = verifyRelease({ ...signed, version, keys });
  if (!verified.ok) return { ok: false, why: 'not_trusted' };
  const says = releaseVersion.whyNotFollow(verified.manifest.version, running);
  if (says !== undefined) return { ok: false, why: 'not_for_this_box', says };
  const release = { manifest: verified.manifest, signed };
  return { ok: true, release, newerNotTrusted: false };
};

// The first one that will do. One that will not is passed over, as a release that was published by mistake
// is not to keep a good one from a box. But if one cannot be had now, an older one is not taken for it.
const firstOf = async (versions: readonly string[], asking: Asking): Promise<Finding> => {
  let last: Exclude<Finding, { ok: true }> = { ok: false, why: 'none' };
  for (const version of versions) {
    // The next one is looked at only if this one will not do.
    // oxlint-disable-next-line eslint/no-await-in-loop
    const finding = await look(version, asking);
    if (finding.ok) return { ...finding, newerNotTrusted: last.why === 'not_trusted' };
    if (finding.why === 'unreachable') return finding;
    last = finding;
  }
  return last;
};

// The newest release that this box may go on to (ADR 0069). The list only says where to look: what counts is
// the signature, and then the version in what was signed.
export const findRelease = async ({
  running,
  highest,
  signal,
  source = releaseSource,
  keys = trustedKeys,
  ...more
}: ToFind): Promise<Finding> => {
  const now = releaseVersion.read(running);
  // It says by itself that a build from a checkout is not updated.
  if (now === undefined) {
    const says = releaseVersion.whyNotFollow(running, running) ?? '';
    return { ok: false, why: 'not_for_this_box', says };
  }
  const limits = { ...updateLimits, ...more.limits };
  const until = AbortSignal.any([signal, AbortSignal.timeout(limits.find)]);
  const listed = await listVersions(source, limits, until);
  if (listed === undefined) return { ok: false, why: 'unreachable' };
  const newer = listed.filter(
    ({ version }) =>
      releaseVersion.compare(version, now) > 0 &&
      (highest === undefined || releaseVersion.compare(version, highest) >= 0),
  );
  const versions = newer.map(({ text }) => text);
  // The looks go to those that this box could take, so that many others never hide one of them. What is
  // left out by its name here could not be taken: the signed version has to be the same. Only if there is
  // none, the newest of the others is looked at, for a reason that is signed.
  const forThisBox = versions.filter(
    (version) => releaseVersion.whyNotFollow(version, running) === undefined,
  );
  return firstOf(
    forThisBox.length === 0 ? versions.slice(0, 1) : forThisBox.slice(0, limits.looks),
    {
      running,
      keys,
      load: (version, name, max) =>
        loadBytes({
          url: `${source.files}/v${version}/${name}`,
          max,
          within: limits.small,
          signal: until,
        }),
    },
  );
};
