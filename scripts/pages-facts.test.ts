import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';

import { dataFolder } from '../apps/fluxd/src/data-folder.ts';
import { placesIn } from '../apps/fluxd/src/install/places-in.ts';
import { ownWorktrees } from '../apps/fluxd/src/repos/own-worktrees.ts';
import { outputFile } from '../apps/fluxd/src/service/output-file.ts';
import { serviceFile } from '../apps/fluxd/src/service/service-file.ts';
import { roomPath } from '../packages/protocol/src/room-path.ts';
import { relayImageSettings } from './release/relay-image-settings.ts';

// Holds what is typed, and each place, number and name in docs/guide.md and docs/releasing.md, against
// where it comes from. A wrong one here can delete the wrong folder or sign the wrong thing. The words
// that a person sees are in pages.test.ts.

const read = (path: string): string => readFileSync(join(import.meta.dirname, '..', path), 'utf8');
const oneLine = (text: string): string => text.replaceAll(/\s+/gu, ' ');

const guide = read('docs/guide.md');
const releasing = read('docs/releasing.md');
const relayPage = read('docs/relay-image.md');
const workflow = read('.github/workflows/release.yml');

const home = '/home/somebody';
const short = (path: string): string => path.replace(home, '~');
const data = dataFolder({}, home);
const { program, versions, link } = placesIn(home);
const worktrees = dirname(ownWorktrees(data).pathOf('session', 1));

// All that a page gives to be typed, or shows as it is printed.
const blocksOf = (page: string): string[] =>
  Array.from(page.matchAll(/^```(?:sh)?\n([^`]+)\n```$/gmu), ([, lines = '']) => lines);

const look = `ls ${short(worktrees)} ${short(data)}/files`;

test('the guide gives just these lines to type, in this order: a look before anything is removed', () => {
  expect(blocksOf(guide)).toEqual([
    'fluxd … is installed and runs as a service.',
    'shasum -a 256 install.sh\nsh install.sh',
    'fluxd service remove\nfluxd data back\nfluxd service install',
    'export FLUXD_REPOS="/the/whole/path"\nfluxd service install',
    'fluxd update --back',
    'fluxd service status',
    'fluxd members\nfluxd members remove <id>',
    look,
    'fluxd remove',
    'fluxd remove --with-data',
  ]);
  expect(guide).toContain(`in the folder of the versions, \`${short(versions)}\`,`);
  expect(read('apps/fluxd/src/files/shared-folder.ts')).toContain("join(data, 'files')");
});

test('the guide says what that look is for', () => {
  const [, rest = ''] = guide.split('**2. Save the work,**');
  const [step = ''] = rest.split('**3. ');
  expect(step).toContain(
    `${look}\n\`\`\`\n\nThese are the worktrees that had to stay, also those of a box`,
  );
  expect(step).toContain('**Nothing in step 4 deletes work that may be nowhere else,');
  // Nobody is told any more to delete the data by hand, where nothing looks for work in it.
  expect(guide).not.toContain('rm -rf');
});

test('the places in the guide are those of the code', () => {
  const rows = Array.from(guide.matchAll(/^\| (.+?) +\| (.+?) +\|$/gmu), ([, what, where]) => [
    what,
    where,
  ]);
  // After the head of the table and its line.
  expect(rows.slice(2)).toEqual([
    ['The program', `\`${short(program)}\``],
    ['The command `fluxd`, a link to it', `\`${short(link)}\``],
    ['The service, on a Mac', `\`${short(serviceFile.pathIn(home))}\``],
    // Held against the code in pages-linux.test.ts.
    ['The service, on Linux', '`~/.config/systemd/user/me.fluxagent.fluxd.service`'],
    ['Your data', `\`${short(data)}\`, or the folder that \`FLUXD_DATA\` names`],
    ['What fluxd says as a service', `\`${outputFile.name}\` in the folder of your data`],
  ]);
});

// The first options of `docker run` on the page of the relay, by their names.
const option = (name: string): string =>
  new RegExp(`--${name} ([^\\s<]+)`, 'u').exec(relayPage)?.[1] ?? '';
const image = /IMAGE: (\S+)/u.exec(workflow)?.[1] ?? '';
const [port = ''] = Object.keys(
  relayImageSettings({}, { version: '', commit: '' })['ExposedPorts'] ?? {},
).map((one) => one.replace('/tcp', ''));
const seconds = /stsSeconds=(\d+)/u.exec(relayPage)?.[1] ?? '';
const labels = relayPage.split('\n').filter((line) => line.startsWith('traefik.http.'));

const inspected =
  '{{.HostConfig.Memory}} {{.HostConfig.MemorySwap}} {{.HostConfig.NanoCpus}} ' +
  '{{.HostConfig.PidsLimit}} {{.HostConfig.ReadonlyRootfs}} {{.HostConfig.RestartPolicy.Name}} ' +
  '{{.HostConfig.PortBindings}} {{.Config.Image}}';
const bytes = (size: string): number => Number(size.replace(/m$/u, '')) * 1024 * 1024;

test('the runbook gives just these lines to type and to compare, in this order', () => {
  expect(labels).toHaveLength(2);
  expect(blocksOf(releasing)).toEqual([
    'git fetch origin v3\ngit push --force origin <commit>:refs/heads/v3-rehearsal',
    'git fetch origin v3\ngit tag v<version> <commit>\ngit push origin v<version>',
    'git clone --branch v<version> https://github.com/Musqet-Rich/flux.git flux-<version>\n' +
      'cd flux-<version>\n' +
      'nvm install "$(cat .node-version)"\n' +
      'node scripts/release/sign-and-publish.ts v<version> <commit>',
    'dig +short rc.fluxagent.me',
    ...labels,
    `docker inspect --format '${inspected}' <container>`,
    [
      bytes(option('memory')),
      bytes(option('memory-swap')),
      Number(option('cpus')) * 1e9,
      option('pids-limit'),
      `true ${option('restart')} map[] ${image}@sha256:…`,
    ].join(' '),
    'curl -s https://rc.fluxagent.me/healthz\n' +
      'curl -sI https://rc.fluxagent.me | grep -i strict-transport\n' +
      `curl -s --max-time 5 http://rc.fluxagent.me:${port}/healthz\n` +
      "curl -s --max-time 5 -o /dev/null -w '%{http_code}\\n' " +
      `wss://rc.fluxagent.me${roomPath.of('a'.repeat(22))}`,
    'gh release edit v<version> --repo github.com/Musqet-Rich/flux --draft=true',
  ]);
  expect(read('apps/fluxd/src/unset-relay.ts')).toContain("'https://rc.fluxagent.me'");
});

test('the relay in Coolify has the image, the port and the header of the release', () => {
  const fields = Array.from(
    releasing.matchAll(/^\| \*\*(.+?)\*\* +\| `(.+?)` +\|$/gmu),
    ([, name, value]) => [name, value] as const,
  );
  expect(image).not.toBe('');
  expect(new Map(fields).get('Image')).toBe(image);
  expect(new Map(fields).get('Ports Exposes')).toBe(port);
  expect(new Map(fields).get('Domains')).toBe('https://rc.fluxagent.me');
  expect(releasing).toContain(`\`strict-transport-security: max-age=${seconds}\``);
});

test('the runbook names the jobs of the workflow', () => {
  const names = Array.from(workflow.matchAll(/^ {4}name: (\w+)$/gmu), ([, name]) => name);
  const [first, second, third] = names;
  expect(names).toHaveLength(3);
  expect(releasing).toContain(`three jobs: \`${first}\`, \`${second}\` and \`${third}\`.`);
  for (const name of [first, third]) expect(releasing).toContain(`- **\`${name}\` fails:**`);
});

const { engines } = JSON.parse(read('package.json')) as { engines: { node: string } };
const [git = ''] = /git \d+\.\d+ or later/u.exec(read('docs/try-it.md')) ?? [];

test('the guide asks for the Node and the git that Flux needs', () => {
  const node = engines.node.replace('>=', '');
  expect(git).not.toBe('');
  expect(guide).toContain(`- Node ${node} or later, and ${git}.`);
});

// What a person presses or waits for, with what makes it so.
test.each([
  ['works once, for ten minutes', 'packages/protocol/src/secure/open-pairing.ts', '= 10 * 60_000'],
  ['up to ten minutes for those', 'apps/fluxd/src/update/wait-for-turns.ts', '= 10 * 60 * second'],
  ['run after ten minutes', 'apps/fluxd/src/update/wait-for-turns.ts', '= 10 * 60 * second'],
  ['up to four levels down', 'apps/fluxd/src/repos/find-repos.ts', 'deepest = 4;'],
  ['open **Settings**, **Devices**, **Add', 'apps/app/src/ui/settings-pages.ts', "'Devices'"],
  ['**Settings**, **Devices**, **Remove**', 'apps/app/src/ui/DevicesPage.tsx', ' Remove '],
  ['**Settings**, **Boxes**, and', 'apps/app/src/ui/settings-pages.ts', "'Boxes'"],
  ['**Details**, **Overview** lists', 'apps/app/src/ui/panel-tabs.ts', "'Overview'"],
  ['**Overview**, **Session**, **Rem', 'apps/app/src/ui/DetailsButton.tsx', 'aria-label="Details"'],
  ['**Session**, **Remove', 'apps/app/src/ui/SessionFold.tsx', 'name="Session"'],
  ['**Session**, **Remove worktree…**', 'apps/app/src/ui/Worktree.tsx', ' Remove worktree… '],
  ['Press **Stop**, the', 'apps/app/src/ui/RunningTurn.tsx', 'aria-label="Stop"'],
  ['the filled square, in every session', 'apps/app/src/ui/drawings.ts', 'fill/stop-fill.svg'],
  ['with a button for each', 'apps/app/src/ui/BackgroundItem.tsx', 'aria-label={`Stop ${title}`}'],
  ['Since when is it lost, or in the', 'apps/fluxd/src/terminal/ask-others.ts', 'Since when is it'],
  ['`2026-12-24 18:30`', 'apps/fluxd/src/terminal/ask-others.ts', '2026-12-24 18:30'],
])('the guide says "%s", and so does %s', (words, file, inCode) => {
  expect(guide).toContain(words);
  expect(oneLine(read(file))).toContain(inCode);
});

// Nothing in the code says these, and without them work is lost, or a bad release goes out again.
test.each([
  ['guide', 'type `sh install.sh --keep-box` or `sh install.sh --set-aside` instead'],
  ['guide', 'On Linux without systemd you see `is installed.`'],
  ['guide', 'Without a service, press Ctrl-C where fluxd runs, type `fluxd data back`'],
  ['guide', '`export FLUXD_DATA=…` and `export FLUXD_REPOS=…`'],
  ['guide', 'No session shows the worktrees of a box that was set aside'],
  ['guide', 'type `git status`: it shows what has no commit'],
  ['guide', '**Your data is still there,**'],
  ['guide', '**One with work that may be nowhere else stays** and is named'],
  ['guide', 'Only the whole word `yes` goes on. Anything else changes nothing'],
  ['guide', 'Safari on a Mac is known for it. **iPhone is untested.**'],
  ['guide', '\n- **iPhone is untested.**\n'],
  ['guide', '**It does not wait: turns that run are cut off at once,**'],
  ['guide', '**If this began with an update, [go back](#go-back) first.**'],
  ['guide', 'with `--keep-box` behind it if you have a box'],
  ['runbook', 'If a box names a later version that you did not publish, do not take the line'],
  ['runbook', '`service (launchd on macOS)` of `ci`. Wait for both.'],
  ['runbook', 'after that nobody can move or delete it'],
  ['runbook', '**Every check of the commit counts,'],
  ['runbook', 'So take `@sha256` off the end of **Image**, and leave **Tag** as it is.'],
  ['runbook', '**Tag** is `sha256-<digest>`, where `<digest>` is what stands behind `@sha256:`'],
  ['runbook', '**The port has to be right before you go on to the labels:**'],
  ['runbook', `\`.loadbalancer.server.port\`: it has to say \`${port}\`.`],
  ['runbook', 'so it becomes `gzip-no-media,flux-hsts`.'],
  ['runbook', '**Do not type the command of step 4 for it again:**'],
] as const)('the %s still says: %s', (page, words) => {
  expect({ guide, runbook: releasing }[page]).toContain(words);
});

// That does not work: GitHub has a rule for the tags of V3.
test('no page speaks of moving or deleting a tag', () => {
  // The branch of the rehearsal is the one thing that is pushed over.
  const all = `${guide}\n${releasing}\n${read('docs/relay-image.md')}`.replace(
    'git push --force origin <commit>:refs/heads/v3-rehearsal',
    '',
  );
  expect(all).not.toMatch(
    /git (?:tag|push)[^\n]* (?:-f|--force|-d|--delete)\b|--cleanup-tag|:refs\/tags/u,
  );
});

test.each(['3.0.0-rc.1', '3.0.0-rc.2', '3.0.0-rc.3'])(
  'the notes of %s say that iPhone is untested',
  (version) => {
    expect(read(`scripts/release/notes/${version}.md`)).toContain('\n- iPhone is untested.\n');
  },
);

test('the runbook names the rehearsal as its workflows do', () => {
  const rehearsal = read('.github/workflows/rehearsal.yml');
  const ci = read('.github/workflows/ci.yml');
  expect(rehearsal).toMatch(/^name: rehearsal$/mu);
  expect(rehearsal).toContain('\n    branches: [v3-rehearsal]\n');
  expect(ci).toMatch(/^name: ci$/mu);
  expect(ci).toContain('\n    name: service (launchd on macOS)\n');
  // Else the jobs of `ci` would not run for that push.
  expect(ci).toContain("\n  push:\n    branches: ['**']\n");
});
