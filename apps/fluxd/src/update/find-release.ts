import type { ReleaseVersion } from '../release/release-version.ts';
import { releaseVersion } from '../release/release-version.ts';
import { trustedKeys } from '../release/trusted-keys.ts';
import { listVersions } from './list-versions.ts';
import type { ReleaseSource } from './release-source.ts';
import { releaseSource } from './release-source.ts';
import { type SignedRelease, signedRelease, type ToAskFor } from './signed-release.ts';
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
export type FoundRelease = SignedRelease;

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

interface Asking extends Omit<ToAskFor, 'version'> {
  readonly running: string;
}

const look = async (version: string, { running, ...asking }: Asking): Promise<Finding> => {
  const asked = await signedRelease({ version, ...asking });
  if (!asked.ok) return asked;
  const says = releaseVersion.whyNotFollow(asked.release.manifest.version, running);
  if (says !== undefined) return { ok: false, why: 'not_for_this_box', says };
  return { ...asked, newerNotTrusted: false };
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
    { running, keys, source, within: limits.small, signal: until },
  );
};
