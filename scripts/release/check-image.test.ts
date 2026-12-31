import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { checkImage } from './check-image.ts';
import { NoAnswer } from './no-answer.ts';

// What comes before the comparison, against a checkout with a relay that only says which build it
// is. `e2e/compare-image.test.ts` has the rest, with an image by Docker.

const tagged = { version: '3.0.0-rc.1', commit: 'c'.repeat(40) };
const health = JSON.stringify(tagged);
let root = '';

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'flux3-check-'));
  await Promise.all(
    ['apps/relay/dist', 'apps/app/dist'].map((name) =>
      mkdir(join(root, name), { recursive: true }),
    ),
  );
  await Promise.all([
    writeFile(join(root, 'apps/relay/dist/licences.txt'), ''),
    writeFile(join(root, 'apps/relay/Dockerfile'), `FROM node:24-slim@sha256:${'a'.repeat(64)}\n`),
    writeFile(
      join(root, 'apps/relay/dist/relay.mjs'),
      `import { createServer } from 'node:http';
      const server = createServer((_, response) => response.end('${health}'));
      server.listen(0, '127.0.0.1', () => {
        console.log('listening on http://127.0.0.1:' + server.address().port);
      });`,
    ),
  ]);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(root, { recursive: true });
});

// Every registry is closed here, and none is really asked.
const closeRegistries = (): string[] => {
  const asked: string[] = [];
  const real = fetch;
  vi.stubGlobal('fetch', (from: URL | string, more?: RequestInit) => {
    const url = String(from);
    if (url.startsWith('http://127.0.0.1:')) return real(url, more);
    asked.push(url);
    return Promise.resolve(new Response('', { status: 401 }));
  });
  return asked;
};

const closed = `ghcr.io does not give musqet-rich/flux-relay-v3 (3.0.0-rc.1): it answers 401.
The relay's image cannot be read: its package is not public, or the workflow has not pushed it.
A new package is closed at first. The owner of the repository makes it public here, once:
  https://github.com/users/Musqet-Rich/packages/container/flux-relay-v3/settings
  under "Danger Zone": "Change visibility", then "Public".
GitHub does not let a public package be made private again.
Then run the same command again.`;

test('a package that is closed is said word for word, with where to open it', async () => {
  const asked = closeRegistries();
  const check = checkImage(root, tagged);
  await expect(check).rejects.toThrow(new NoAnswer(closed));
  await expect(check).rejects.toThrow(NoAnswer);
  expect(asked).toContain('https://ghcr.io/v2/musqet-rich/flux-relay-v3/manifests/3.0.0-rc.1');
});

test('one that is asked for by its digest is not looked for by the tag', async () => {
  const asked = closeRegistries();
  const digest = `sha256:${'d'.repeat(64)}`;
  await expect(checkImage(root, tagged, digest)).rejects.toThrow(`(${digest})`);
  expect(asked.filter((url) => url.includes('ghcr.io'))).toEqual([
    `https://ghcr.io/v2/musqet-rich/flux-relay-v3/manifests/${digest}`,
  ]);
});

test.each([{ version: '3.0.0-rc.2' }, { commit: 'd'.repeat(40) }, { commit: null }])(
  'a relay that is not of %j is refused before any registry is asked',
  async (other) => {
    const asked = closeRegistries();
    await expect(checkImage(root, { ...tagged, ...other })).rejects.toThrow(
      `The built relay says it is ${tagged.version}, ${tagged.commit}.`,
    );
    expect(asked).toEqual([]);
  },
);
