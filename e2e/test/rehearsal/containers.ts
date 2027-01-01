import { execFileSync, spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { TestContext } from 'node:test';

import { ownDockerFolder } from '../own-docker-folder.ts';
import { pushRegistry } from '../push-registry.ts';
import { type ProxyLines, proxyLines, type Side } from './proxy-lines.ts';

ownDockerFolder();

const docker = (...args: readonly string[]): string =>
  execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

// Of this run alone. Also what a test that is ended by Ctrl-C has left.
const undo: (() => void)[] = [];
process.once('exit', () => {
  for (const one of undo.toReversed()) {
    try {
      one();
    } catch {
      // It is gone already.
    }
  }
});

// The relay's image of a built checkout, as the workflow makes it, pushed to a registry on this machine.
// Gives where that is, and the image by its digest.
const pushed = async (
  t: TestContext,
  checkout: string,
  version: string,
): Promise<{ registry: string; image: string }> => {
  const host = await pushRegistry(t);
  const name = `${host}/flux/relay`;
  const script = join(checkout, 'scripts/build-image.ts');
  const options = ['--quiet', '--platform', 'linux/amd64', '--provenance=false'];
  const tag = `${name}:${version}`;
  execFileSync(process.execPath, [script, ...options, '--tag', tag], { stdio: 'pipe' });
  undo.push(() => {
    docker('image', 'rm', '--force', tag);
  });
  // Not in one go, as the registry is in this process.
  const pushing = spawn('docker', ['push', '--quiet', tag], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  assert.deepEqual(await once(pushing, 'close'), [0, null]);
  const { headers } = await fetch(`http://${host}/v2/flux/relay/manifests/${version}`);
  const image = `${name}@${String(headers.get('docker-content-digest'))}`;
  return { registry: `http://${host}`, image };
};

// Waits until the container is healthy. One that ends at its start never says how it is.
const healthy = async (id: string): Promise<void> => {
  const about = ['event=health_status', 'event=die', `container=${id}`];
  // From the beginning, so that nothing is missed.
  const events = spawn(
    'docker',
    ['events', '--since', '10m', ...about.flatMap((one) => ['--filter', one])],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  try {
    const [line] = (await once(createInterface({ input: events.stdout }), 'line')) as [string];
    if (line.includes('health_status: healthy')) return;
    const { stdout, stderr } = spawnSync('docker', ['logs', id], { encoding: 'utf8' });
    throw new TypeError(`the container does not get healthy. It says:\n${stdout}${stderr}`);
  } finally {
    events.kill();
  }
};

export interface Containers {
  // Runs the relay as docs/relay-image.md says, under this name in the network, until it is healthy.
  readonly relay: (image: string, name: string) => Promise<void>;
  // Ends it as an update does. Gives how long Docker took, in milliseconds.
  readonly stop: (name: string) => Promise<number>;
  // Which relays the proxy hands new connections to, in turn.
  readonly lead: (...names: readonly string[]) => void;
  // The proxy ends the connections of all apps, or of all boxes.
  readonly cut: (whose: Side) => void;
  // From now on the proxy swallows what the apps send to this relay (`up`), or what they get from it.
  readonly swallow: (way: 'up' | 'down', name: string) => void;
  readonly lines: ProxyLines;
  // Of the proxy, the only one with an open port, and that for this machine alone.
  readonly address: string;
  // A container of this image in the network of the proxy, which so has the same address in there as out
  // here. It does nothing until it is told to. Gives its id.
  readonly beside: (image: string) => string;
}

const limits =
  '--memory 768m --memory-swap 768m --cpus 1 --pids-limit 64 --read-only --cap-drop ALL --security-opt no-new-privileges';

type Pull = 'missing' | 'never';
interface Started {
  readonly id: string;
  readonly network: string;
}

// A container that is not started yet, and is gone after the run.
const create = (pull: Pull, ...args: readonly string[]): string => {
  const id = docker('create', '--pull', pull, ...args);
  undo.push(() => {
    docker('rm', '--force', id);
  });
  return id;
};

// The base of the relay's image with one file of ours, in a network of its own.
const startProxy = (folder: string, inside: string, outside: string): Started => {
  const network = docker('network', 'create', `flux3-rehearsal-${crypto.randomUUID()}`);
  undo.push(() => {
    docker('network', 'rm', network);
  });
  const place = join(import.meta.dirname, '../../../apps/relay/Dockerfile');
  const [, base = ''] = /^FROM (\S+)$/mu.exec(readFileSync(place, 'utf8')) ?? [];
  const command = ['node', '/tmp/proxy.ts', '/tmp', '0.0.0.0', inside];
  const options = ['--network', network, '--init', '--publish', `127.0.0.1:${outside}:${inside}`];
  const id = create('missing', ...options, base, ...command);
  for (const file of ['key.pem', 'certificate.pem']) {
    docker('cp', join(folder, file), `${id}:/tmp/${file}`);
  }
  docker('cp', join(import.meta.dirname, 'proxy.ts'), `${id}:/tmp/proxy.ts`);
  docker('start', id);
  return { id, network };
};

// A network with the proxy. `folder` has the certificate. `port` is a free one, or Docker takes one.
const start = (t: TestContext, folder: string, port?: number): Containers => {
  const inside = String(port ?? 8443);
  const { id: proxy, network } = startProxy(folder, inside, String(port ?? ''));
  // Whole at once, as the proxy reads it at any moment.
  const tell = (file: string, text: string): void => {
    const write = `printf '%s\\n' "$1" > /tmp/new && mv /tmp/new "/tmp/$2"`;
    docker('exec', proxy, 'sh', '-c', write, 'sh', text, file);
  };
  const ids = new Map<string, string>();
  return {
    address: `https://${docker('port', proxy, `${inside}/tcp`)}`,
    beside: (image) => {
      const options = ['--init', '--network', `container:${proxy}`];
      const id = create('missing', ...options, image, 'sleep', '2h');
      docker('start', id);
      return id;
    },
    relay: async (image, name) => {
      // It is here since it was pushed, and its registry is in this process, which waits for Docker here.
      const named = ['--network', network, '--network-alias', name];
      const id = create('never', ...named, ...limits.split(' '), image);
      ids.set(name, id);
      docker('start', id);
      await healthy(id);
    },
    cut: (whose) => {
      docker('kill', '--signal', whose === 'app' ? 'SIGUSR2' : 'SIGHUP', proxy);
    },
    stop: async (name) => {
      const begun = performance.now();
      const stopping = spawn('docker', ['stop', ids.get(name) ?? ''], { stdio: 'ignore' });
      assert.deepEqual(await once(stopping, 'close'), [0, null], `${name} was not stopped`);
      return performance.now() - begun;
    },
    lead: (...names) => {
      tell('to', names.map((name) => `${name}:8797`).join('\n'));
    },
    swallow: (way, name) => {
      tell('swallow', `${way} ${name}`);
    },
    lines: proxyLines(t, proxy),
  };
};

export const containers = { docker, pushed, start };
