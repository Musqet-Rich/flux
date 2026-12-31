import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

import { askBuiltRelay } from './ask-built-relay.ts';
import { BuildError } from './build-error.ts';

// `pnpm run build:image`: the relay's image from the files that are built (docs/relay-image.md).
// What is typed after it goes to `docker build`, such as `--tag <name>`. It pushes nothing.
//
// Its labels say what the built relay itself says, so they cannot name another build.

const root = join(import.meta.dirname, '..');

try {
  const { version, commit } = await askBuiltRelay(join(root, 'apps/relay/dist/relay.mjs'));
  const { status } = spawnSync(
    'docker',
    [
      'build',
      '--file',
      join(root, 'apps/relay/Dockerfile'),
      '--build-arg',
      `VERSION=${version}`,
      '--build-arg',
      `COMMIT=${commit ?? 'none'}`,
      ...process.argv.slice(2),
      join(root, 'apps'),
    ],
    { stdio: 'inherit' },
  );
  if (status !== 0) throw new BuildError('Docker made no image.');
} catch (error) {
  if (!(error instanceof BuildError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
