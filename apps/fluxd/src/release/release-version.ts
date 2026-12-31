// The versions a release of fluxd can have (ADR 0069): `3.1.0`, or `3.1.0-rc.2` for a candidate.
// Nothing else is one, so a build from a checkout (`3.0.0-dev.0`) never passes for a release. The
// versions before 3 were another program.
export interface ReleaseVersion {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  // The number of the candidate. A release has none.
  readonly candidate?: number;
}

// At most six digits, so every number is exact and a version is short enough to show.
const pattern =
  /^([3-9]|[1-9]\d{1,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})(?:-rc\.([1-9]\d{0,5}))?$/u;

const read = (text: string): ReleaseVersion | undefined => {
  const found = pattern.exec(text);
  if (found === null) return undefined;
  const [, major, minor, patch, candidate] = found;
  const core = { major: Number(major), minor: Number(minor), patch: Number(patch) };
  return candidate === undefined ? core : { ...core, candidate: Number(candidate) };
};

// Above zero if `a` is the newer one. A release comes after all its candidates.
const compare = (a: ReleaseVersion, b: ReleaseVersion): number =>
  a.major - b.major ||
  a.minor - b.minor ||
  a.patch - b.patch ||
  // Two releases: infinity less infinity is no number, and neither is newer.
  (a.candidate === b.candidate ? 0 : (a.candidate ?? Infinity) - (b.candidate ?? Infinity));

const isSameLine = (a: ReleaseVersion, b: ReleaseVersion): boolean =>
  a.major === b.major && a.minor === b.minor && a.patch === b.patch;

// Why a box that runs `running` does not go on to `offered`, or nothing if it may. It goes only to a
// newer one of the same major version. A released box takes no candidate, and a candidate only the
// next ones of its own line, or a release. What it goes by is the signed version, never what GitHub
// says of a release.
const whyNotFollow = (offered: string, running: string): string | undefined => {
  const now = read(running);
  if (now === undefined)
    return `This fluxd (${running}) is not a release, so it cannot be updated.`;
  const next = read(offered);
  if (next === undefined) return 'What was offered is not a version of a release.';
  if (compare(next, now) <= 0) return `${offered} is not newer than ${running}, which runs here.`;
  // What fits 3.x is promised for 3.x only. A later 3.x may allow more; what a box out there allows
  // can never be taken back.
  if (next.major !== now.major) {
    return `${offered} is another major version than ${running}, and a box does not update to that.`;
  }
  if (next.candidate === undefined) return undefined;
  if (now.candidate === undefined) return `${offered} is a candidate, and ${running} is a release.`;
  return isSameLine(next, now)
    ? undefined
    : `${offered} is a candidate for another release than ${running}.`;
};

export const releaseVersion: {
  read: typeof read;
  compare: typeof compare;
  whyNotFollow: typeof whyNotFollow;
} = { read, compare, whyNotFollow };
