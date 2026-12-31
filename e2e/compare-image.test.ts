import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';

import { askBuiltRelay } from '../scripts/ask-built-relay.ts';
import { checkImage } from '../scripts/release/check-image.ts';
import type { Registry } from '../scripts/release/open-registry.ts';
import { serveImage } from './serve-image.ts';
import { makeImage } from './test/make-image.ts';
import { pushImage } from './test/push-image.ts';
import { showImage } from './test/show-image.ts';

// Whether the signer finds an image made by Docker, as the release workflow makes it, to be that of
// this build, and one with a small change not. Run by `pnpm run e2e:image`. The image is served by a
// registry on this machine and pushed to no other; its base is asked of Docker's own registry.

const root = join(import.meta.dirname, '..');
const limit = { timeout: 180_000 };

const built = () => askBuiltRelay(join(root, 'apps/relay/dist/relay.mjs'));

// Another version of Docker may write another form. If one is refused, all of it is shown.
const passes = async (t: TestContext, image: Registry, reference: string): Promise<void> => {
  const { digest, type, bytes } = await image.manifest(reference);
  t.diagnostic(`Docker wrote it as ${type}`);
  try {
    assert.equal(
      await checkImage(root, await built(), reference, image),
      `ghcr.io/musqet-rich/flux-relay-v3@${digest}`,
    );
  } catch (error) {
    await showImage(t, image, bytes);
    throw error;
  }
};

await test('an image as the workflow makes it passes', limit, async (t) => {
  const image = await serveImage(t, makeImage.make(t));
  await passes(t, image, (await image.manifest('the-version')).digest);
});

// `docker save` and `docker push` need not write the same manifest, and the pushed one counts.
await test('what a real `docker push` sends passes', limit, async (t) => {
  await passes(t, await pushImage(t, makeImage.make(t), 'the-version'), 'the-version');
});

const refuses = (what: string, line: string, message: RegExp) =>
  test(`one with ${what} changed on top of it does not`, limit, async (t) => {
    const image = await serveImage(t, await makeImage.changed(t, line));
    await assert.rejects(checkImage(root, await built(), 'the-version', image), { message });
  });

await Promise.all([
  refuses(
    'the relay',
    'COPY --chmod=644 relay.mjs /flux/relay/',
    /relay\.mjs in the image is not from this build/u,
  ),
  refuses('a variable', 'ENV NODE_OPTIONS=--inspect', /settings or labels/u),
  refuses(
    'the commit in the label',
    `LABEL org.opencontainers.image.revision=${'0'.repeat(40)}`,
    /settings or labels/u,
  ),
]);

await test('another build than the one that is tagged is refused', limit, async () => {
  const other = { version: '3.0.0-rc.99', commit: '0'.repeat(40) };
  await assert.rejects(checkImage(root, other), /The built relay says it is/u);
});
