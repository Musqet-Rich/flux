import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import { signRelease } from '../../../scripts/release/sign-release.ts';
import type { RehearsedImage } from './image.ts';
import { releasing, type World } from './releasing.ts';
import { signing } from './signing.ts';
import type { Changes } from './versions.ts';

// For a version whose relay nobody runs.
const noImage = `ghcr.io/musqet-rich/flux-relay-v3@sha256:${'0'.repeat(64)}`;
const withoutImage: RehearsedImage = { image: noImage, check: () => Promise.resolve(noImage) };

// Makes a version and publishes it, by the lines of the workflow and by the signer. `imageOf` makes the
// relay's image of it.
export const publish = async (
  t: TestContext,
  world: World,
  version: string,
  { imageOf, ...changes }: Changes & { imageOf?: (tag: string) => Promise<RehearsedImage> } = {},
): Promise<RehearsedImage> => {
  const tag = `v${version}`;
  const commit = world.versions.add(version, changes);
  const { status, said } = releasing.runWorkflow(world, tag, commit)();
  assert.equal(status, 0, said);
  const image = (await imageOf?.(tag)) ?? withoutImage;
  await signRelease(signing(t, world, { tag, commit, image }));
  return image;
};
