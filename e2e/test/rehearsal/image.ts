import type { TestContext } from 'node:test';

import { buildTagged, type TaggedBuild } from '../../../scripts/release/build-tagged.ts';
import { checkImage } from '../../../scripts/release/check-image.ts';
import { openRegistry } from '../../../scripts/release/open-registry.ts';
import { containers } from './containers.ts';
import type { World } from './releasing.ts';

export interface RehearsedImage {
  // To run it by its digest.
  readonly image: string;
  // What the signer asks of it, in a checkout of its own: the build there is held against it.
  readonly check: (root: string, build: TaggedBuild, digest?: string) => Promise<string>;
}

// The job that makes the relay's image of this tag, in a new clone. A registry on this machine has it.
export const makeImage = async (
  t: TestContext,
  { versions }: World,
  tag: string,
): Promise<RehearsedImage> => {
  const checkout = versions.clone(tag);
  buildTagged(checkout, tag);
  const { registry, image } = await containers.pushed(t, checkout, tag.slice(1));
  return {
    image,
    check: (root, { tagged }, digest) =>
      checkImage(root, tagged, digest, openRegistry(registry, 'flux/relay')),
  };
};
