import type { ReleaseVersion } from '../release/release-version.ts';
import { releaseVersion } from '../release/release-version.ts';
import { loadBytes } from './load-bytes.ts';
import type { ReleaseSource } from './release-source.ts';
import type { UpdateLimits } from './update-limits.ts';

export interface ListedVersion {
  // As it is written, without the `v` of its tag.
  readonly text: string;
  readonly version: ReleaseVersion;
}

const tagOf = (entry: unknown): string =>
  typeof entry === 'object' &&
  entry !== null &&
  'tag_name' in entry &&
  typeof entry.tag_name === 'string'
    ? entry.tag_name
    : '';

const parse = (bytes: Uint8Array): unknown[] | undefined => {
  try {
    const page: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return Array.isArray(page) ? page : undefined;
  } catch {
    return undefined;
  }
};

// The tags of one page and all after it. Nothing if one of them cannot be had.
const tagsFrom = async (
  source: ReleaseSource,
  limits: UpdateLimits,
  signal: AbortSignal,
  page = 1,
): Promise<string[] | undefined> => {
  const url = `${source.list}?per_page=${String(limits.perPage)}&page=${String(page)}`;
  const loaded = await loadBytes({ url, max: limits.page, within: limits.small, signal });
  const entries = loaded.ok ? parse(loaded.bytes) : undefined;
  // One with more in it than was asked for is no page of GitHub's.
  if (entries === undefined || entries.length > limits.perPage) return undefined;
  const tags = entries.map((entry) => tagOf(entry));
  if (entries.length < limits.perPage || page === limits.pages) return tags;
  const more = await tagsFrom(source, limits, signal, page + 1);
  return more === undefined ? undefined : [...tags, ...more];
};

// The versions of fluxd that a list from outside names, the newest first, by the order of versions and
// not by that of the list. Only a hint: nobody has signed it. The releases of V2 are in the same list, and
// theirs are no versions here. After `limits.pages` full pages the rest is left out. Nothing if one of
// the pages cannot be had.
export const listVersions = async (
  source: ReleaseSource,
  limits: UpdateLimits,
  signal: AbortSignal,
): Promise<ListedVersion[] | undefined> => {
  const tags = await tagsFrom(source, limits, signal);
  if (tags === undefined) return undefined;
  return [...new Set(tags)]
    .flatMap((tag) => {
      const text = tag.startsWith('v') ? tag.slice(1) : '';
      const version = releaseVersion.read(text);
      return version === undefined ? [] : [{ text, version }];
    })
    .toSorted((one, other) => releaseVersion.compare(other.version, one.version));
};
