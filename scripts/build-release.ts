import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { BuildError } from './build-error.ts';
import { gitIn } from './git-in.ts';
import { hashesOf } from './hashes-of.ts';
import { refuseUncommitted } from './refuse-uncommitted.ts';
import { refuseV2Names } from './refuse-v2-names.ts';

// `pnpm run build:release`: fluxd, the relay and the app as a release has them, in the `dist` of
// each, all made from the commit that is checked out. It releases nothing.

const root = join(import.meta.dirname, '..');
const apps = ['app', 'fluxd', 'relay'];

const buildAll = (): string => {
  // Else it would name a commit that it was not made from.
  refuseUncommitted(root);
  const commit = gitIn(root, 'rev-parse', 'HEAD').trim();
  const { status } = spawnSync('corepack', ['pnpm', 'run', 'build'], {
    cwd: root,
    // By NODE_ENV Vite would choose another React.
    env: { ...process.env, NODE_ENV: 'production', FLUX3_RELEASE_COMMIT: commit },
    stdio: 'inherit',
  });
  if (status !== 0) throw new BuildError('The build failed.');
  for (const app of apps) {
    // Also what was only copied there, which no bundler looks at.
    refuseV2Names(
      readdirSync(join(root, 'apps', app, 'dist'), { recursive: true, encoding: 'utf8' }),
    );
  }
  return commit;
};

try {
  const commit = buildAll();
  const folders = apps.map((app) => `apps/${app}/dist`);
  console.log(`\n${hashesOf(root, folders)}\n\nBuilt from commit ${commit}.`);
} catch (error) {
  if (!(error instanceof BuildError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
