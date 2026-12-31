const write = (commit: string, image: string): string =>
  `A release candidate of Flux V3, made from commit ${commit}.\n\nThe relay: \`${image}\``;

const imageIn = (notes: string): string | undefined =>
  /^The relay: `([^`]+@sha256:[\da-f]{64})`$/mu.exec(notes)?.[1];

// The notes of a release. They name the relay's image by its digest, as its tag can be moved, and
// the operator runs the one that they name.
export const releaseNotes = { write, imageIn };
