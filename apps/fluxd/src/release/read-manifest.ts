import { readJson } from '@flux/protocol';

import { releaseFiles } from './release-files.ts';
import { releaseLimits } from './release-limits.ts';
import { releaseVersion } from './release-version.ts';

export interface ReleaseFile {
  name: string;
  // In bytes, so that a download can stop there.
  size: number;
  // Of its bytes, in small hex letters.
  sha256: string;
}

// What is signed of a release (ADR 0069). A field may be added later, and a box passes over one
// that it does not know. What is here keeps its name and its meaning.
export interface ReleaseManifest {
  product: 'fluxd';
  version: string;
  // The commit it was built from.
  commit: string;
  // When it was made, such as `2027-01-31T12:00:00Z`.
  date: string;
  // The number that a candidate sends in its `hello` (2-messages-versions, 3.5). A release needs none.
  rcFormat?: number | undefined;
  // The lowest version of Node it runs on.
  node: string;
  files: ReleaseFile[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isMatch = (value: unknown, pattern: RegExp): value is string =>
  typeof value === 'string' && pattern.test(value);

const isWhole = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= max;

const isDate = (value: unknown): value is string => {
  if (!isMatch(value, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/u)) return false;
  const at = new Date(value);
  // The 31st of February is moved on to March, so it does not come back as it was.
  return !Number.isNaN(at.getTime()) && at.toISOString() === value.replace('Z', '.000Z');
};

const isFile = (value: unknown): value is ReleaseFile =>
  isRecord(value) &&
  typeof value['name'] === 'string' &&
  releaseFiles.isName(value['name']) &&
  isWhole(value['size'], releaseLimits.file) &&
  isMatch(value['sha256'], /^[0-9a-f]{64}$/u);

const isFiles = (value: unknown): value is ReleaseFile[] => {
  if (!Array.isArray(value) || value.length > releaseLimits.files) return false;
  if (!value.every((one) => isFile(one))) return false;
  const names = new Set(value.map((file) => file.name));
  return names.size === value.length && names.has(releaseFiles.needed);
};

// A candidate has to say its `rcFormat`.
const isVersion = (value: unknown, rcFormat: unknown): value is string => {
  const version = typeof value === 'string' ? releaseVersion.read(value) : undefined;
  return version !== undefined && (version.candidate === undefined || rcFormat !== undefined);
};

const isManifest = (value: unknown): value is ReleaseManifest =>
  isRecord(value) &&
  value['product'] === 'fluxd' &&
  isVersion(value['version'], value['rcFormat']) &&
  isMatch(value['commit'], /^[0-9a-f]{40}$/u) &&
  isDate(value['date']) &&
  (value['rcFormat'] === undefined || isWhole(value['rcFormat'], Number.MAX_SAFE_INTEGER)) &&
  isMatch(value['node'], /^[1-9]\d{0,3}\.\d{1,4}\.\d{1,4}$/u) &&
  isFiles(value['files']);

const textOf = (bytes: Uint8Array): string | undefined => {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
};

// From the bytes to a manifest, or to nothing if anything about it is odd. `readJson` has already
// refused a field that is there twice. Read only what has been verified: `verify-release.ts`.
export const readManifest = (bytes: Uint8Array): ReleaseManifest | undefined => {
  const reading = readJson(textOf(bytes), releaseLimits.manifest);
  return reading.ok && isManifest(reading.value.data) ? reading.value.data : undefined;
};
