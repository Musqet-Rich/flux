import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { TestContext } from 'node:test';
import { test } from 'node:test';

import { askRelay } from './ask-relay.ts';

// The image of the relay (docs/relay-image.md), made from the built files and run as that page says.
// Run by `pnpm run e2e:image`, which builds first. It needs Docker, and loads the base image if it is
// not there. It removes only what it has made.

const root = join(import.meta.dirname, '..');
const dockerfile = join(root, 'apps/relay/Dockerfile');
const limit = { timeout: 120_000 };

const docker = (...args: readonly string[]): string =>
  execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const build = (...args: readonly string[]): string =>
  docker('build', '--quiet', '--file', dockerfile, ...args, join(root, 'apps'));

// Made as `pnpm run build:image` does it. Gives the id of the image, which has no name that could be
// looked for anywhere else.
const made = (): string => {
  const script = join(root, 'scripts/build-image.ts');
  return execFileSync(process.execPath, [script, '--quiet'], { encoding: 'utf8' }).trim();
};
const make = (t: TestContext): string => {
  const image = made();
  t.after(() => docker('image', 'rm', '--force', image));
  return image;
};

// As docs/relay-image.md says it. The port is any free one, for this machine only.
const start = (t: TestContext): string => {
  const options = '--read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 64';
  const limits = '--memory 768m --memory-swap 768m --cpus 1 --publish 127.0.0.1::8797';
  const image = made();
  const id = docker(
    'run',
    '--pull',
    'never',
    '--detach',
    ...options.split(' '),
    ...limits.split(' '),
    image,
  );
  t.after(() => {
    docker('rm', '--force', id);
    docker('image', 'rm', '--force', image);
  });
  return id;
};

const healthy = async (t: TestContext, id: string): Promise<void> => {
  const filters = ['--filter', `container=${id}`, '--filter', 'event=health_status'];
  // From the beginning, so that nothing is missed.
  const events = spawn('docker', ['events', '--since', '10m', ...filters], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(() => events.kill());
  const [line] = (await once(createInterface({ input: events.stdout }), 'line')) as [string];
  assert.match(line, /health_status: healthy/u);
};

const hashesIn = async (folder: string): Promise<string[]> => {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile());
  return Promise.all(
    files.map(async ({ parentPath, name }) => {
      const file = join(parentPath, name);
      const hash = createHash('sha256')
        .update(await readFile(file))
        .digest('hex');
      return `${hash} ${file.slice(folder.length + 1)}`;
    }),
  );
};

await test('it is made of the base and of copied files, and of nothing else', async () => {
  const lines = (await readFile(dockerfile, 'utf8')).split('\n');
  const steps = lines.flatMap((line) => /^[A-Z]+(?= )/u.exec(line) ?? []);
  const known = ['FROM', 'ARG', 'LABEL', 'COPY', 'ENV', 'EXPOSE', 'USER', 'HEALTHCHECK'];
  assert.deepEqual(
    steps.filter((step) => ![...known, 'ENTRYPOINT'].includes(step)),
    [],
  );
  const node = (await readFile(join(root, '.node-version'), 'utf8')).trim();
  const bases = lines.filter((line) => line.startsWith('FROM '));
  assert.equal(bases.length, 1);
  const [base = ''] = bases;
  assert.match(base, /@sha256:[0-9a-f]{64}$/u);
  assert.ok(base.startsWith(`FROM node:${node}-`), 'the Node of .node-version');
});

await test(
  'its files are those of the build, and the relay cannot change them',
  limit,
  async (t) => {
    const image = make(t);
    const look = `const { createHash } = require('node:crypto');
    const { readdirSync, readFileSync, statSync } = require('node:fs');
    for (const name of readdirSync('/flux', { recursive: true })) {
      const { mode, uid } = statSync('/flux/' + name);
      const isFile = statSync('/flux/' + name).isFile();
      if (uid !== 0 || (mode & 0o777) !== (isFile ? 0o644 : 0o755)) console.log('open: ' + name);
      if (!isFile) continue;
      const hash = createHash('sha256').update(readFileSync('/flux/' + name)).digest('hex');
      console.log(hash + ' ' + name);
    }`;
    const inside = docker(
      'run',
      '--pull',
      'never',
      '--rm',
      '--entrypoint',
      'node',
      image,
      '-e',
      look,
    ).split('\n');
    const [relay, app] = await Promise.all(
      ['relay', 'app'].map((name) => hashesIn(join(root, 'apps', name, 'dist'))),
    );
    const built = [
      ...(relay ?? []).map((line) => line.replace(' ', ' relay/')),
      ...(app ?? []).map((line) => line.replace(' ', ' app/')),
    ];
    assert.deepEqual(inside.toSorted(), built.toSorted());
  },
);

await test('it cannot be made without saying which build it is', limit, () => {
  assert.throws(() => build('--build-arg', 'VERSION=1.2.3'), /COMMIT: is missing/u);
  assert.throws(() => build('--build-arg', 'COMMIT=c0ffee'), /VERSION: is missing/u);
});

await test('it runs without root or a disk to write on, and serves the app', limit, async (t) => {
  const id = start(t);
  await healthy(t, id);
  const address = `http://${docker('port', id, '8797/tcp')}`;
  const health = await (await fetch(`${address}/healthz`)).text();
  const { ok, version, commit } = JSON.parse(health) as Record<string, unknown>;
  assert.equal(ok, true);
  // The labels name the build that is inside. One by hand has no commit.
  const labels = JSON.parse(docker('inspect', '--format', '{{json .Config.Labels}}', id)) as Record<
    string,
    string
  >;
  assert.equal(labels['org.opencontainers.image.version'], version);
  assert.equal(labels['org.opencontainers.image.revision'], commit ?? 'none');
  // What the check has printed is kept with the state.
  const state = JSON.parse(docker('inspect', '--format', '{{json .State.Health.Log}}', id)) as {
    Output: string;
  }[];
  assert.equal(state.at(-1)?.Output, health);
  assert.match(await (await fetch(address)).text(), /<title>/u);
  assert.equal(docker('exec', id, 'id', '-u'), '1000');

  docker('stop', id);
  assert.equal(docker('inspect', '--format', '{{.State.ExitCode}}', id), '0');
});

await test('each client counts by the address that the proxy gives', limit, async (t) => {
  const id = start(t);
  await healthy(t, id);
  const room = `http://${docker('port', id, '8797/tcp')}/v3/${'A'.repeat(22)}`;
  // 30 in a minute, and all of them come from one machine.
  const first = await Promise.all(
    Array.from({ length: 31 }, () => askRelay.joinFor(room, '192.0.2.1')),
  );
  assert.equal(first.filter((status) => status === 101).length, 30);
  assert.equal(first.filter((status) => status === 429).length, 1);
  assert.equal(await askRelay.joinFor(room, '192.0.2.2'), 101);
});
