import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

import { ownDockerFolder } from './own-docker-folder.ts';

ownDockerFolder();

const release = ['--quiet', '--platform', 'linux/amd64', '--provenance=false'];

const docker = (...args: readonly string[]): string =>
  execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const remove = (t: TestContext, image: string): void => {
  t.after(() => {
    docker('image', 'rm', '--force', image);
  });
};

// Gives the image another name as well, until the test is over.
const name = (t: TestContext, id: string, as: string): void => {
  docker('tag', id, as);
  remove(t, as);
};

// The relay's image from what is built, as the release workflow makes it. Gives its id.
const make = (t: TestContext): string => {
  const script = join(import.meta.dirname, '../../scripts/build-image.ts');
  const id = execFileSync(process.execPath, [script, ...release], { encoding: 'utf8' }).trim();
  remove(t, id);
  return id;
};

// The same with one more line of a Dockerfile on top of it, which needs a name for that.
const changed = async (t: TestContext, line: string): Promise<string> => {
  const good = `flux3-changed-${randomUUID()}`;
  name(t, make(t), good);
  const folder = await mkdtemp(join(tmpdir(), 'flux3-changed-'));
  t.after(() => rm(folder, { recursive: true }));
  await writeFile(join(folder, 'relay.mjs'), 'another relay');
  await writeFile(join(folder, 'Dockerfile'), `FROM ${good}\n${line}\n`);
  const id = docker('build', ...release, folder);
  remove(t, id);
  return id;
};

export const makeImage: { make: typeof make; changed: typeof changed; name: typeof name } = {
  make,
  changed,
  name,
};
