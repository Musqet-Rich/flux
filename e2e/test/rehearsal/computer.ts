import { join } from 'node:path';
import type { TestContext } from 'node:test';

import { type Program, program } from '../program.ts';
import { type Containers, containers } from './containers.ts';
import { filesOfAgent } from './files-of-agent.ts';
import { givenEnv } from './given-env.ts';
import type { World } from './releasing.ts';

// The computer of a person who installs fluxd: a container with Node, git and curl, and an ordinary user
// with a home that has nothing in it. No folder of this machine is in there, and there is no service. The
// agent is the scripted one.

const { docker } = containers;
const image =
  'node:24.20.0-bookworm@sha256:be23f54a88d34e8824c741b19b91064094f92c1c97b194144bfc8b50d67258e2';
const home = '/home/node';
const own = '/rehearsal';
// What the pretend GitHub consists of.
const servers = ['serve-github.ts', 'answer-as-github.ts', 'stored.ts'];

export interface Computer {
  // Types a line in a new terminal window, and gives what came of it.
  readonly type: (line: string) => Promise<{ status: unknown; said: string }>;
  // The same for one that goes on.
  readonly open: (line: string) => Program;
  // All files in the home, by their path and what is in them, but for the history of the agent.
  readonly files: () => string[];
  // Every message that an agent has read.
  readonly read: () => string[];
  // Runs fluxd in a window of its own, until it is there.
  readonly fluxd: () => Promise<Program>;
  // What was published since is at its GitHub too.
  readonly sync: () => void;
  // Changes something behind the back of the person, as root.
  readonly meddle: (line: string) => void;
  // A folder of its GitHub with the files of this version.
  readonly assets: (version: string) => string;
}

// Gives the certificate's place in there, once the pretend GitHub answers.
const fill = (id: string, { folder, github }: World, meddle: (line: string) => void): string => {
  meddle(`mkdir -p ${own}/github ${own}/certificate`);
  const files = [
    ...filesOfAgent(),
    ...servers.map((name) => [join(import.meta.dirname, name), name]),
    ...['key.pem', 'certificate.pem'].map((name) => [join(folder, name), `certificate/${name}`]),
    [`${join(folder, 'github')}/.`, 'github'],
  ];
  for (const [from = '', to = ''] of files) docker('cp', from, `${id}:${own}/${to}`);
  const [certificate, port] = [`${own}/certificate/certificate.pem`, String(github.port)];
  const claude = `#!/bin/sh\nexec node ${own}/scripted-claude.ts "$@"\n`;
  // By this the line for github.com runs as it stands on the page.
  const curlrc = `cacert = ${certificate}\nconnect-to = "github.com:443:127.0.0.1:${port}"\n`;
  meddle(
    [
      `chmod -R a+rX ${own}`,
      `printf '${claude}' > /usr/local/bin/claude`,
      'chmod 755 /usr/local/bin/claude',
      `printf '${curlrc}' > ${home}/.curlrc`,
    ].join('\n'),
  );
  const serve = ['node', `${own}/serve-github.ts`, `${own}/github`, `${own}/certificate`, port];
  docker('exec', '--detach', '--user', 'root', id, ...serve);
  meddle(
    `curl --silent --insecure --output /dev/null --retry 30 --retry-delay 1 --retry-connrefused https://127.0.0.1:${port}/`,
  );
  return certificate;
};

export const startComputer = (t: TestContext, world: World, net: Containers): Computer => {
  const id = net.beside(image);
  const meddle = (line: string): void => {
    docker('exec', '--user', 'root', id, 'sh', '-ec', line);
  };
  const certificate = fill(id, world, meddle);
  const given = [`NODE_EXTRA_CA_CERTS=${certificate}`, `FLUXD_RELAY=${net.address}`, 'TERM=xterm'];
  const env = given.flatMap((one) => ['--env', one]);
  // As a new window: the shell reads its files again.
  const window = ['exec', '--interactive', '--user', 'node', '--workdir', home, ...env, id];
  const line = 'exec script -qec "$1" /dev/null';
  const open = (typed: string): Program =>
    program.watched(t, givenEnv(), 'docker', window.concat('bash', '-lc', line, 'bash', typed));
  return {
    meddle,
    open,
    sync: () => {
      docker('cp', `${join(world.folder, 'github')}/.`, `${id}:${own}/github`);
    },
    assets: (version) => `${own}/github/assets/v${version}`,
    type: (typed) => program.result(open(typed)),
    files: () => {
      const list = `cd ${home} && find . -type f -not -path './.claude/projects/*' -exec sha256sum {} +`;
      return docker('exec', '--user', 'node', id, 'sh', '-c', list)
        .split('\n')
        .map((text) => text.replace(/^(\S+) +(.*)$/u, '$2 $1'))
        .toSorted();
    },
    read: () =>
      docker('exec', id, 'sh', '-c', `cat ${home}/.claude/projects/made-up/*.jsonl`)
        .split('\n')
        .map((text) => JSON.stringify((JSON.parse(text) as { message: unknown }).message)),
    fluxd: async () => {
      const running = open('fluxd');
      await running.until('data folder');
      return running;
    },
  };
};
