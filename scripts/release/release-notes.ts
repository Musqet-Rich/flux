import { createHash } from 'node:crypto';

import type { TaggedBuild } from './build-tagged.ts';

// `text` is that of `version-notes.ts`.
const write = (
  commit: string,
  image: string,
  { files, tagged }: Pick<TaggedBuild, 'files' | 'tagged'>,
  text: string,
): string => {
  const script = createHash('sha256').update(files.get('install.sh') ?? '');
  const flux = 'https://github.com/Musqet-Rich/flux';
  const address = `${flux}/releases/download/v${tagged.version}/install.sh`;
  return [
    `A release candidate of Flux V3, made from commit ${commit}.`,
    text,
    `**Read the guide first:** ${flux}/blob/v${tagged.version}/docs/guide.md`,
    'To install it, type this in a terminal window of your own:',
    `\`\`\`sh\ncurl -fsSL --proto '=https' ${address} | sh\n\`\`\``,
    `SHA-256 of install.sh: \`${script.digest('hex')}\``,
    `The relay: \`${image}\``,
  ].join('\n\n');
};

// None if there are two, as nobody could say which one counts.
const imageIn = (notes: string): string | undefined => {
  const [one, ...more] = notes.matchAll(/^The relay: `([^`]+@sha256:[\da-f]{64})`$/gmu);
  return more.length === 0 ? one?.[1] : undefined;
};

// The notes of a release. They name the relay's image by its digest, as its tag can be moved, and
// the operator runs the one that they name. Whoever loads install.sh first can hold it against the
// hash there. The line that installs has the version in it, so it stands here and on no page. The guide
// is linked as it was at this version, since the one on the branch moves on.
export const releaseNotes = { write, imageIn };
