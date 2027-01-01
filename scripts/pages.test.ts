import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';

// Holds the pages that a person follows word for word against the code, so that they do not go stale
// unseen: docs/guide.md for who uses Flux, and docs/releasing.md for who releases it.
// What is typed there, and the places and numbers, are in pages-facts.test.ts.

const root = join(import.meta.dirname, '..');
const read = (path: string): string => readFileSync(join(root, path), 'utf8');

const pages = { guide: read('docs/guide.md'), releasing: read('docs/releasing.md') };
const both = Object.entries(pages);

const sourcesIn = (folder: string): string[] =>
  readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.(?:tsx?|sh)$/u.test(name) && !/\.test\.tsx?$/u.test(name))
    .map((name) => read(join(folder, name)));

// A long sentence is written over more than one line in the code, joined or not.
const oneLine = (text: string): string =>
  text.replaceAll(/['"`]\s*\+\s*['"`]/gu, '').replaceAll(/\s+/gu, ' ');

const code = {
  box: oneLine(sourcesIn('apps/fluxd/src').join('\n')),
  app: oneLine(sourcesIn('apps/app/src').join('\n')),
  release: oneLine(
    [...sourcesIn('scripts/release'), read('.github/workflows/release.yml')].join('\n'),
  ),
};

// As its usage has them, with and without the part that can be left out.
const commandsOf = (usage: string): string[] =>
  Array.from(usage.matchAll(/^(fluxd.*?) {2,}/gmu), ([, one = '']) => [
    one,
    one.replace(/ \[.*\]$/u, ''),
  ]).flat();

// What ends with a full stop is a sentence that fluxd says. In a line of text, or as a line of its own to be typed.
const typedIn = (page: string): string[] => [
  ...Array.from(page.matchAll(/(?<=`)fluxd [a-z-][^`\n]*[^`\n.](?=`)/gu), ([one]) => one),
  ...Array.from(page.matchAll(/^```sh\n([^`]+)^```/gmu), ([, lines = '']) => lines.split('\n'))
    .flat()
    .filter((line) => line.startsWith('fluxd ')),
];

test.each(both)('every command of fluxd in %s is one that it has', (_, page) => {
  const known = commandsOf(read('apps/fluxd/src/index.ts').replace('const usage = `', ''));
  const typed = typedIn(page);
  expect(typed.length).toBeGreaterThan(0);
  expect(typed.filter((one) => !known.includes(one))).toEqual([]);
});

// What the pages say that a person sees, or presses. Each has to be in the page and in the code.
test.each([
  ['guide', 'box', 'is installed and runs as a service.'],
  ['guide', 'box', 'Are they the same?'],
  ['guide', 'box', 'It is a member now.'],
  ['guide', 'box', 'is in force again'],
  ['guide', 'box', 'NOT FOUND'],
  ['guide', 'box', '--keep-box'],
  ['guide', 'box', '--set-aside'],
  ['guide', 'box', 'fluxd is removed.'],
  ['guide', 'box', 'Install fluxd again'],
  ['guide', 'app', 'Was it lost or stolen?'],
  ['guide', 'app', 'Add a device'],
  ['guide', 'app', 'Look for a newer version'],
  ['guide', 'app', 'Update to'],
  ['guide', 'app', 'Update now, without waiting'],
  ['guide', 'app', 'A newer version of this app is there'],
  ['guide', 'app', 'Reload'],
  ['guide', 'app', 'Later'],
  ['guide', 'app', 'They are the same, let it in'],
  ['guide', 'app', "Flux can't pair with this device"],
  ['guide', 'app', "Flux can't pair with this browser"],
  ['releasing', 'release', 'There are no notes for'],
  ['releasing', 'release', 'Building the same commit here.'],
  ['releasing', 'release', "Reading the relay's image, all of it."],
  [
    'releasing',
    'release',
    'The draft has exactly these files, and this image is made of the same build:',
  ],
  ['releasing', 'release', 'Type the version to sign it:'],
  ['releasing', 'release', 'macOS now asks for the password of your keychain.'],
  ['releasing', 'release', 'Loading everything back before it goes out.'],
  ['releasing', 'release', 'It is out. Looking at all of it once more.'],
  ['releasing', 'release', 'is published as a prerelease. '],
  ['releasing', 'release', 'The latest release is still'],
  ['releasing', 'release', 'These checks have not passed'],
  ['releasing', 'release', 'What GitHub has is not what was built here'],
  ['releasing', 'release', "The relay's image cannot be read"],
  ['releasing', 'release', 'The Keychain gave no key: cancelled, or a wrong password'],
  ['releasing', 'release', 'That is a key that no box trusts'],
  ['releasing', 'release', 'GitHub has other notes than those that were written here'],
  ['releasing', 'release', 'has no draft'],
  ['releasing', 'release', 'has more than one release'],
  ['releasing', 'release', 'is not marked as a prerelease'],
  ['releasing', 'release', 'which is none of V2'],
  ['releasing', 'release', 'It is public. Take it back now'],
  ['releasing', 'release', '--repo github.com/Musqet-Rich/flux --draft=true'],
  [
    'releasing',
    'release',
    'https://github.com/users/Musqet-Rich/packages/container/flux-relay-v3/settings',
  ],
  ['releasing', 'release', 'flux-release-signing'],
] as const)('%s and the code of the %s say: %s', (page, part, words) => {
  expect(oneLine(pages[page])).toContain(words.trim());
  expect(code[part]).toContain(words);
});

// What is typed behind `docker run` on the page of the relay, by its name.
const runOptions = (page: string): Map<string, string> => {
  const [run = ''] = /^docker run [^`]+/mu.exec(page) ?? [];
  const parts = run.replaceAll('\\\n', '').matchAll(/--([a-z-]+)(?: +([^\s<-]\S*))?/gu);
  return new Map(Array.from(parts, ([, name = '', value = '']) => [name, value]));
};

// The value of a field in the table for Coolify.
const field = (name: string): string | undefined =>
  new RegExp(`^\\| \\*\\*${name}\\*\\* +\\| \`(.*?)\` +\\|$`, 'mu').exec(pages.releasing)?.[1];

test('the relay gets the limits in Coolify that its own page gives it', () => {
  const options = runOptions(read('docs/relay-image.md'));
  expect(field('CPU limit')).toBe(options.get('cpus'));
  expect(field('Memory limit')).toBe(options.get('memory'));
  expect(field('Memory and swap limit')).toBe(options.get('memory-swap'));
  const custom = ['read-only', 'cap-drop', 'security-opt', 'pids-limit'].map((name) =>
    `--${name} ${String(options.get(name))}`.trim(),
  );
  expect(field('Custom Docker Options')).toBe(custom.join(' '));
});

// The headings of a page as GitHub makes places of them.
const placesOf = (page: string): string[] =>
  Array.from(page.matchAll(/^#+ (.+)$/gmu), ([, heading = '']) =>
    heading
      .toLowerCase()
      .replaceAll(/[^\w\s-]/gu, '')
      .replaceAll(' ', '-'),
  );

const leads = (from: string, link: string): boolean => {
  const [path = '', place] = link.split('#');
  const file = path === '' ? from : join(dirname(from), path);
  if (!existsSync(join(root, file))) return false;
  return place === undefined || placesOf(read(file)).includes(place);
};

const linksIn = (page: string): string[] =>
  Array.from(page.matchAll(/\]\(([^)\s]+)\)/gu), ([, link = '']) => link).filter(
    (link) => !link.startsWith('https:'),
  );

test.each([
  'README.md',
  'docs/guide.md',
  'docs/releasing.md',
  'docs/try-it.md',
  'docs/relay-image.md',
  'docs/architecture.md',
  'docs/design/3-security.md',
])('every link of %s inside this repository leads somewhere', (name) => {
  expect(linksIn(read(name)).filter((link) => !leads(name, link))).toEqual([]);
});

test('every file of the repository that the runbook names is there', () => {
  const named = Array.from(
    pages.releasing.matchAll(/(?:apps|scripts)\/[\w./-]+\.ts/gu),
    ([one]) => one,
  );
  expect(named).toContain('scripts/release/sign-and-publish.ts');
  expect(named.filter((one) => !existsSync(join(root, one)))).toEqual([]);
});

// It would be wrong after the next candidate. The line that installs is in the notes of each release.
test.each(both)('%s has no version in an address or a command', (_, page) => {
  expect(page).not.toMatch(/releases\/download/u);
  expect(page).not.toMatch(/\bv3\.\d+\.\d+/u);
});
