// `3.1.0`, `3.1.0-rc.2` for a candidate, and `3.1.0-dev` for a build by hand, which comes before all of them
// (ADR 0069).
const pattern =
  /^(?<major>\d{1,6})\.(?<minor>\d{1,6})\.(?<patch>\d{1,6})(?:-(?:rc\.(?<candidate>\d{1,6})|dev(?:\.\d{1,6})?))?$/u;

const read = (text: string): number[] | undefined => {
  const groups = pattern.exec(text)?.groups;
  if (groups === undefined) return undefined;
  const { major, minor, patch, candidate } = groups;
  const last = text.includes('-') ? Number(candidate ?? -1) : Number.POSITIVE_INFINITY;
  return [Number(major), Number(minor), Number(patch), last];
};

// Whether the first one comes after the other. No if either cannot be read.
const isNewer = (text: string, than: string): boolean => {
  const [one, other] = [read(text), read(than)];
  if (one === undefined || other === undefined) return false;
  const at = one.findIndex((part, index) => part !== other[index]);
  return at !== -1 && (one[at] ?? 0) > (other[at] ?? 0);
};

export const versionOrder = { isNewer };
