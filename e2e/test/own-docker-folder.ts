import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

// From here on every `docker` of this process has settings of its own, so that it knows no sign-in and
// asks no helper for one. With nothing in them, Docker would take the helper of the system by itself,
// such as the Keychain, so there is an entry for a server that cannot exist. The programs that Docker
// is made of are still found. Which Docker it is, says `DOCKER_HOST`, or it is the one at the usual
// place: the choice of a context is not in here.
export const ownDockerFolder = (): void => {
  const folder = mkdtempSync(join(tmpdir(), 'flux3-docker-'));
  // Not as a hook of the tests, which can come before the last of them.
  process.once('exit', () => {
    rmSync(folder, { recursive: true });
  });
  writeFileSync(join(folder, 'config.json'), '{"auths":{"none.invalid":{}}}');
  symlinkSync(join(homedir(), '.docker/cli-plugins'), join(folder, 'cli-plugins'));
  process.env['DOCKER_CONFIG'] = folder;
};
