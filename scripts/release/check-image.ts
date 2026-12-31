import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { askBuiltRelay } from '../ask-built-relay.ts';
import { BuildError } from '../build-error.ts';
import { compareImage } from './compare-image.ts';
import { openRegistry, type Registry } from './open-registry.ts';

const imageName = 'musqet-rich/flux-relay-v3';

// GitHub gives the same answer for a package that is closed and for one that is not there.
const toOpenIt =
  "The relay's image cannot be read: its package is not public, or the workflow has not pushed it.\n" +
  'A new package is closed at first. The owner of the repository makes it public here, once:\n' +
  '  https://github.com/users/Musqet-Rich/packages/container/flux-relay-v3/settings\n' +
  '  under "Danger Zone": "Change visibility", then "Public".\n' +
  'GitHub does not let a public package be made private again.\n' +
  'Then run the same command again.';

const baseOf = (root: string): { name: string; digest: string } => {
  const file = readFileSync(join(root, 'apps/relay/Dockerfile'), 'utf8');
  const [line, ...more] = Array.from(
    file.matchAll(/^FROM (node):[\w.-]+@(sha256:[\da-f]{64})$/gmu),
  );
  const [, name, digest] = line ?? [];
  if (name === undefined || digest === undefined || more.length > 0) {
    throw new BuildError('The Dockerfile of the relay does not name one base by its digest.');
  }
  return { name: `library/${name}`, digest };
};

// What the Dockerfile copies, by its path in the image.
const filesOf = (root: string): Map<string, Uint8Array> => {
  const [relay, app] = [join(root, 'apps/relay/dist'), join(root, 'apps/app/dist')];
  const inApp = readdirSync(app, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  return new Map([
    ...['relay.mjs', 'licences.txt'].map((name): [string, Uint8Array] => [
      `flux/relay/${name}`,
      readFileSync(join(relay, name)),
    ]),
    ...inApp.map((file): [string, Uint8Array] => [
      `flux/app/${relative(app, file)}`,
      readFileSync(file),
    ]),
  ]);
};

// Holds the relay's image of this version against the build in this checkout, and gives its full
// name with its digest. It is the one with the version as its tag, or another by its digest. Its
// labels have to say what the built relay says at `/healthz`. Only a build by hand has no commit, so
// none can pass for a tag. A test gives a registry of its own.
export const checkImage = async (
  root: string,
  tagged: { readonly version: string; readonly commit: string | null },
  reference: string = tagged.version,
  image: Registry = openRegistry('https://ghcr.io', imageName, toOpenIt),
): Promise<string> => {
  const files = filesOf(root);
  const said = await askBuiltRelay(join(root, 'apps/relay/dist/relay.mjs'));
  if (said.version !== tagged.version || said.commit !== tagged.commit) {
    throw new BuildError(`The built relay says it is ${said.version}, ${said.commit}.`);
  }
  const { name, digest } = baseOf(root);
  const found = await compareImage({
    image,
    reference,
    base: openRegistry('https://registry-1.docker.io', name),
    baseDigest: digest,
    // As `build-image.ts` writes it.
    build: { version: said.version, commit: said.commit ?? 'none' },
    files,
  });
  return `ghcr.io/${imageName}@${found}`;
};
