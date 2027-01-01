import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build, resolveConfig } from 'vite';

// The pretend fluxd is in no release of the app (ADR 0067). `pnpm run e2e` builds the app as a
// release does before this runs.

const app = fileURLToPath(new URL('../apps/app/', import.meta.url));

// Its package, its first call, and names of the boxes, accounts and sessions it makes up.
const marks = [
  'pretend-fluxd',
  'pretendFluxd',
  'attic-laptop',
  'made-up-org',
  'example.invalid',
  'Check the guide',
];

const found = async (folder: string, words = marks): Promise<string[]> => {
  const files = await readdir(folder, { recursive: true, withFileTypes: true });
  const texts = await Promise.all(
    files
      .filter((file) => file.isFile())
      .map(async (file) => {
        const path = join(file.parentPath, file.name);
        return `${path}\n${await readFile(path, 'utf8')}`;
      }),
  );
  assert.ok(texts.length > 1, `there is no build in ${folder}`);
  return words.filter((mark) => texts.some((text) => text.includes(mark)));
};

await test('the build of a release holds nothing of the pretend fluxd', async () => {
  assert.deepEqual(await found(join(app, 'dist')), []);
});

// Else a release would show nothing, and nobody would see it before it is out.
await test('the build of a release can be paired and has the real way to a box', async () => {
  const folder = join(app, 'dist');
  assert.deepEqual(await found(folder, ['fluxd pair', 'flux.trial']), ['fluxd pair', 'flux.trial']);
});

// Without this the first test would pass for ever once those names are changed.
await test('the build of the demo is caught by the same search', { timeout: 60_000 }, async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'flux-demo-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await build({
    root: app,
    mode: 'demo',
    logLevel: 'error',
    build: { outDir: folder, emptyOutDir: true },
  });
  const caught = await found(folder);
  for (const mark of ['attic-laptop', 'made-up-org', 'example.invalid', 'Check the guide']) {
    assert.ok(caught.includes(mark), `${mark} is not in the demo any more: choose another name`);
  }
});

const folderOf = async (mode: string): Promise<string> =>
  (await resolveConfig({ root: app, mode }, 'build', mode)).build.outDir;

// Each of these packages asks for its licence to go with it.
await test('the licences of the packages in the app are beside it', async () => {
  const text = await readFile(join(app, 'dist', 'licences.txt'), 'utf8');
  const named = Array.from(text.matchAll(/^([\w@/-]+) \d+\.\d+\.\d+$/gmu), ([, name]) => name);
  assert.deepEqual(named, [
    '@fontsource/noto-sans-math',
    '@phosphor-icons/core',
    'marked',
    'react',
    'react-dom',
    'scheduler',
    'temml',
  ]);
});

// Most chats have no maths. A word that only Temml has, and one that only the rest has.
await test('Temml is in a file of its own', async () => {
  const folder = join(app, 'dist/assets');
  const names = (await readdir(folder)).filter((name) => name.endsWith('.js'));
  const texts = await Promise.all(names.map((name) => readFile(join(folder, name), 'utf8')));
  const having = (word: string): string[] =>
    names.filter((_, at) => texts[at]?.includes(word) === true);
  assert.deepEqual(having('smallmatrix').length, 1);
  assert.match(having('smallmatrix')[0] ?? '', /^make-maths-/u);
  assert.deepEqual(having('fluxd pair').length, 1);
  assert.match(having('fluxd pair')[0] ?? '', /^index-/u);
});

// Whoever packs `dist` without building it first would ship the invented boxes.
await test('a demo is not built where a release is', async () => {
  assert.equal(await folderOf('production'), 'dist');
  assert.notEqual(await folderOf('demo'), 'dist');
});

// The relay lets the page run its own files only.
await test('the page has no script or style written into it', async () => {
  const page = await readFile(join(app, 'dist', 'index.html'), 'utf8');
  assert.doesNotMatch(page, /<style|\sstyle=|\son\w+=|<script(?![^>]*\ssrc="\/)[^>]*>/u);
});

// Else a page that is kept dark begins with a light one. Vite writes the tag, `vite.config.ts` adds
// this to it.
await test('nothing is painted before the script has set the theme', async () => {
  const page = await readFile(join(app, 'dist', 'index.html'), 'utf8');
  assert.match(page, /<script(?=[^>]*\ssrc="\/)(?=[^>]*\sblocking="render")[^>]*>/u);
});
