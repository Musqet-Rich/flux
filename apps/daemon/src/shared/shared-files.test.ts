import { attachment } from '@flux/protocol';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, realpath, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { fileContent } from '../file-content.ts';
import { sharedFiles } from './shared-files.ts';

// The shared folder's reads (ADR 0063 § 9). Its containment is a security boundary, tested as
// one: no absolute path, no `..`, and no symlink that resolves outside the root, for a list and a
// read alike.

const setup = async () => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'flux-shared-')));
  const root = join(base, 'files');
  const outside = join(base, 'outside');
  await mkdir(join(root, 'notes'), { recursive: true });
  await mkdir(outside);
  await writeFile(join(root, 'report.md'), '# Report\n');
  await writeFile(join(root, 'notes', 'a.txt'), 'a');
  await writeFile(join(outside, 'secret.txt'), 'secret');
  return { base, root, outside };
};

const refused = { code: 'bad_params' };

// No file has a writer.
const none = (real: string): { session: string } | undefined =>
  new Map<string, { session: string }>().get(real);

// Every path refused by both a read and a list.
const allRefused = async (root: string, paths: string[]): Promise<void> => {
  await Promise.all(
    paths.map(async (path) => {
      await expect(sharedFiles.read(root, path)).rejects.toMatchObject(refused);
      await expect(sharedFiles.list(root, path)).rejects.toMatchObject(refused);
    }),
  );
};

test('a list inside the root shows folders first, then files, with size and time', async () => {
  const { root } = await setup();
  const entries = await sharedFiles.list(root, '');
  expect(entries).toEqual([
    { name: 'notes', kind: 'dir', size: 0, modifiedAt: expect.any(String) },
    { name: 'report.md', kind: 'file', size: 9, modifiedAt: expect.any(String) },
  ]);
  expect((await sharedFiles.list(root, 'notes')).map((e) => e.name)).toEqual(['a.txt']);
});

test('the root is made on first use', async () => {
  const { base } = await setup();
  const root = join(base, 'fresh', 'files');
  expect(await sharedFiles.list(root, '')).toEqual([]);
  expect(await sharedFiles.recent(root, 50, none)).toEqual([]);
});

test('a read inside the root returns the content, its size and media type', async () => {
  const { root } = await setup();
  expect(await sharedFiles.read(root, 'report.md')).toMatchObject({
    content: '# Report\n',
    binary: false,
    size: 9,
    mime: 'text/markdown',
  });
  expect(await sharedFiles.read(root, 'notes/a.txt')).toMatchObject({ content: 'a' });
});

test('an absolute path, a .. segment and a path through a file are refused', async () => {
  const { root, outside } = await setup();
  await allRefused(root, [join(outside, 'secret.txt'), join(root, 'report.md'), '/etc/hosts']);
  await allRefused(root, ['..', '../outside/secret.txt', 'notes/../report.md', 'notes\\..\\x']);
  await expect(sharedFiles.read(root, 'notes')).rejects.toMatchObject(refused);
  await expect(sharedFiles.list(root, 'report.md')).rejects.toMatchObject(refused);
  await expect(sharedFiles.read(root, 'missing.md')).rejects.toMatchObject({ code: 'not_found' });
});

test('a symlink resolving outside the root is refused and left out of the listing', async () => {
  const { root, outside } = await setup();
  await symlink(join(outside, 'secret.txt'), join(root, 'leak.txt'));
  await symlink(outside, join(root, 'leakdir'));
  await symlink(join(root, 'report.md'), join(root, 'alias.md'));
  await symlink(join(root, 'gone'), join(root, 'broken'));
  await expect(sharedFiles.read(root, 'leak.txt')).rejects.toMatchObject(refused);
  await expect(sharedFiles.read(root, 'leakdir/secret.txt')).rejects.toMatchObject(refused);
  await expect(sharedFiles.list(root, 'leakdir')).rejects.toMatchObject(refused);
  expect((await sharedFiles.list(root, '')).map((e) => e.name)).toEqual([
    'notes',
    'alias.md',
    'report.md',
  ]);
  expect(await sharedFiles.read(root, 'alias.md')).toMatchObject({ content: '# Report\n' });
});

test('a root reached through a symlink still serves what is inside it', async () => {
  const { base, root } = await setup();
  const linked = join(base, 'linked');
  await symlink(root, linked);
  expect(await sharedFiles.read(linked, 'report.md')).toMatchObject({ content: '# Report\n' });
  expect((await sharedFiles.list(linked, '')).map((e) => e.name)).toEqual(['notes', 'report.md']);
});

// Incompressible bytes, as a zip or a jpeg: base64 of a slice must still fit the relay's 1 MiB
// frame once deflate has failed to shrink it, so a slice is `attach.read`'s size, not 1 MiB.
test('an offset read returns raw base64 slices of at most the read size, for a download', async () => {
  const { root } = await setup();
  const step = attachment.limits.readBytes;
  const big = randomBytes(step + 10);
  await writeFile(join(root, 'big.zip'), big);
  const first = await sharedFiles.read(root, 'big.zip', 0);
  expect(first).toMatchObject({ binary: true, truncated: true, size: big.length });
  expect(Buffer.from(first.content, 'base64')).toEqual(big.subarray(0, step));
  expect(first.content.length).toBeLessThan(800 * 1024);
  const rest = await sharedFiles.read(root, 'big.zip', step);
  expect(rest).toMatchObject({ truncated: false, mime: 'application/zip' });
  expect(Buffer.from(rest.content, 'base64')).toEqual(big.subarray(step));
  expect(await sharedFiles.read(root, 'report.md', 100)).toMatchObject({
    content: '',
    truncated: false,
  });
});

test('a read with no offset sends binary as the first slice and text up to the cap', async () => {
  const { root } = await setup();
  const big = randomBytes(attachment.limits.readBytes + 10);
  await writeFile(join(root, 'small.bin'), Buffer.from([0, 1, 2]));
  await writeFile(join(root, 'big.bin'), big);
  expect(await sharedFiles.read(root, 'small.bin')).toEqual({
    content: Buffer.from([0, 1, 2]).toString('base64'),
    binary: true,
    truncated: false,
    size: 3,
    mime: 'application/octet-stream',
  });
  const head = await sharedFiles.read(root, 'big.bin');
  expect(head).toMatchObject({ binary: true, truncated: true, size: big.length });
  expect(Buffer.from(head.content, 'base64')).toEqual(big.subarray(0, attachment.limits.readBytes));
  const whole = await sharedFiles.read(root, 'report.md');
  expect(whole).toMatchObject({ content: '# Report\n', binary: false, truncated: false });
  expect(whole.hash).toMatch(/^[0-9a-f]{64}$/u);
});

// Only the cap is read; a multi-byte character the cut splits is dropped, not sent as binary.
test('a text file over the cap sends its head as text, a split character dropped, no hash', async () => {
  const { root } = await setup();
  const text = `${'a'.repeat(fileContent.cap - 1)}é and more`;
  await writeFile(join(root, 'long.md'), text);
  const head = await sharedFiles.read(root, 'long.md');
  expect(head).toEqual({
    content: 'a'.repeat(fileContent.cap - 1),
    binary: false,
    truncated: true,
    size: Buffer.byteLength(text),
    mime: 'text/markdown',
  });
  await writeFile(join(root, 'nul.log'), Buffer.alloc(fileContent.cap + 4, 0));
  await writeFile(join(root, 'bad.log'), Buffer.alloc(fileContent.cap + 4, 0xff));
  expect(await sharedFiles.read(root, 'nul.log')).toMatchObject({ binary: true, truncated: true });
  expect(await sharedFiles.read(root, 'bad.log')).toMatchObject({ binary: true, truncated: true });
});

// About 90 bytes of JSON an entry: an uncapped folder of thumbnails would outgrow one frame.
test('a listing returns at most 5000 entries, folders first', async () => {
  const { root } = await setup();
  const names = Array.from({ length: 5001 }, (_, i) => `t${String(i).padStart(4, '0')}.jpg`);
  await mkdir(join(root, 'thumbs'));
  await Promise.all(names.map((n) => writeFile(join(root, 'thumbs', n), '')));
  await mkdir(join(root, 'thumbs', 'z-dir'));
  const entries = await sharedFiles.list(root, 'thumbs');
  expect(entries).toHaveLength(5000);
  expect(entries[0]).toMatchObject({ name: 'z-dir', kind: 'dir' });
  expect(entries.at(-1)).toMatchObject({ name: 't4998.jpg' });
});

test('recent lists files anywhere under the root, newest first, with their writer', async () => {
  const { root, outside } = await setup();
  await utimes(join(root, 'report.md'), 1000, 1000);
  await utimes(join(root, 'notes', 'a.txt'), 2000, 2000);
  await symlink(join(outside, 'secret.txt'), join(root, 'leak.txt'));
  const writers = new Map([[join(root, 'report.md'), { session: 's1', title: 'Build' }]]);
  const files = await sharedFiles.recent(root, 50, (real) => writers.get(real));
  expect(files).toEqual([
    { path: 'notes/a.txt', size: 1, modifiedAt: new Date(2_000_000).toISOString() },
    {
      path: 'report.md',
      size: 9,
      modifiedAt: new Date(1_000_000).toISOString(),
      writer: { session: 's1', title: 'Build' },
    },
  ]);
  expect(await sharedFiles.recent(root, 1, none)).toHaveLength(1);
});
