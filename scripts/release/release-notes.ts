import { createHash } from 'node:crypto';

import type { BuiltRelease } from './manifest-of-build.ts';

const write = (commit: string, image: string, { files }: Pick<BuiltRelease, 'files'>): string => {
  const script = createHash('sha256').update(files.get('install.sh') ?? '');
  return [
    `A release candidate of Flux V3, made from commit ${commit}.`,
    `The relay: \`${image}\``,
    `SHA-256 of install.sh: \`${script.digest('hex')}\``,
  ].join('\n\n');
};

const imageIn = (notes: string): string | undefined =>
  /^The relay: `([^`]+@sha256:[\da-f]{64})`$/mu.exec(notes)?.[1];

// The notes of a release. They name the relay's image by its digest, as its tag can be moved, and
// the operator runs the one that they name. Whoever loads install.sh first can hold it against the
// hash there.
export const releaseNotes = { write, imageIn };
