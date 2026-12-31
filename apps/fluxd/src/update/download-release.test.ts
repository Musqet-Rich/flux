// @full-writes
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

import { diskSteps } from '../../test/disk-steps.ts';
import { madeRelease } from '../../test/made-release.ts';
import type { StandInReleases } from '../../test/stand-in-releases.ts';
import { standInReleases } from '../../test/stand-in-releases.ts';
import { filesIn, tempFolder } from '../../test/temp-folder.ts';
import type { ToDownload } from './download-release.ts';
import { downloadRelease } from './download-release.ts';
import { findRelease } from './find-release.ts';

const { bytesOf, files } = madeRelease;
const { signal } = new AbortController();
const fluxd = '/files/v3.0.0-rc.3/fluxd.mjs';

interface Found {
  readonly github: StandInReleases;
  readonly order: ToDownload;
}

// A release that was found, still to be loaded, and a folder to load it into.
const found = async (): Promise<Found> => {
  const [github, into] = await Promise.all([standInReleases(), tempFolder()]);
  github.publish('3.0.0-rc.3');
  const { source, keys } = github;
  const running = '3.0.0-rc.2';
  const finding = await findRelease({ running, highest: undefined, signal, source, keys });
  expect.assert(finding.ok);
  return { github, order: { release: finding.release, into, signal, source } };
};

test('gives a folder with all the files, the manifest and its signature', async () => {
  const { order } = await found();
  const downloaded = await downloadRelease(order);
  expect.assert(downloaded.ok);
  const { folder } = downloaded;
  expect(await filesIn(order.into)).toEqual([expect.stringMatching(/^\.new-/u)]);
  const { manifest, signature } = order.release.signed;
  const all = [...files, ['manifest.json', manifest], ['manifest.json.sig', signature]] as const;
  expect((await filesIn(folder)).toSorted()).toEqual(all.map(([name]) => name).toSorted());
  for (const [name, bytes] of all) {
    // oxlint-disable-next-line eslint/no-await-in-loop
    expect(await readFile(join(folder, name))).toEqual(Buffer.from(bytes));
  }
});

const modeOf = async (path: string): Promise<number> => (await stat(path)).mode & 0o777;

test('only this user can read them', async () => {
  const { order } = await found();
  const downloaded = await downloadRelease(order);
  expect.assert(downloaded.ok);
  const { folder } = downloaded;
  expect(await modeOf(folder)).toBe(0o700);
  const modes = await Promise.all([...files.keys()].map((name) => modeOf(join(folder, name))));
  expect(new Set(modes)).toEqual(new Set([0o600]));
});

test.each([
  { what: 'one byte changed', body: 'console.log("fluxD");\n' },
  { what: 'one byte less', body: 'console.log("fluxd");' },
  { what: 'one byte more', body: 'console.log("fluxd");\n\n' },
  { what: 'nothing in it', body: '' },
])('a file with $what: no folder', async ({ body }) => {
  const { github, order } = await found();
  github.answer(fluxd, (answer) => answer.end(body));
  expect(await downloadRelease(order)).toEqual({ ok: false, why: 'not_trusted' });
  expect(await filesIn(order.into)).toEqual([]);
});

test('nothing of a file is written before it was checked', async () => {
  const { github, order } = await found();
  github.answer(fluxd, (answer) => answer.end('console.log("fluxD");\n'));
  const written: string[] = [];
  const end = diskSteps(['openSync', 'writeFileSync'], (step) => {
    written.push(step);
  });
  onTestFinished(end);
  expect(await downloadRelease(order)).toEqual({ ok: false, why: 'not_trusted' });
  expect(written).toEqual([]);
});

test('reads no more of a file than the size that was signed', async () => {
  const { github, order } = await found();
  // Whoever waited for more would wait until the time is over.
  github.answer(fluxd, (answer) => answer.write('console.log("fluxd");\n\n'));
  const downloaded = await downloadRelease({ ...order, limits: { file: 1000 } });
  expect(downloaded).toEqual({ ok: false, why: 'not_trusted' });
});

test('the drive has all of it, the names too, before it is given', async () => {
  const { order } = await found();
  const steps: string[] = [];
  const end = diskSteps(['writeFileSync', 'fsyncSync'], (step) => {
    steps.push(step);
  });
  onTestFinished(end);
  expect(await downloadRelease(order)).toMatchObject({ ok: true });
  // Each file, the manifest and its signature, and then the folder.
  const each = Array.from({ length: files.size + 2 }, () => ['writeFileSync', 'fsyncSync']);
  expect(steps).toEqual([...each.flat(), 'fsyncSync']);
});

test('the last file is missing: no folder, though the first was good', async () => {
  const { github, order } = await found();
  github.answer('/files/v3.0.0-rc.3/licences.txt', (answer) => answer.writeHead(404).end());
  expect(await downloadRelease(order)).toEqual({ ok: false, why: 'not_trusted' });
  expect(await filesIn(order.into)).toEqual([]);
});

test.each([{ file: 50 }, { load: 50 }])('takes no longer than %o', async (limits) => {
  const { github, order } = await found();
  github.answer(fluxd, () => {});
  expect(await downloadRelease({ ...order, limits })).toEqual({ ok: false, why: 'unreachable' });
  expect(await filesIn(order.into)).toEqual([]);
});

test('ends when it is told to, and the next try is whole', async () => {
  const { github, order } = await found();
  const stop = new AbortController();
  github.answer(fluxd, () => {
    stop.abort();
  });
  const stopped = await downloadRelease({ ...order, signal: stop.signal });
  expect(stopped).toEqual({ ok: false, why: 'unreachable' });
  expect(await filesIn(order.into)).toEqual([]);
  github.publish('3.0.0-rc.3');
  expect(await downloadRelease(order)).toMatchObject({ ok: true });
});

test.each(['openSync', 'writeFileSync', 'fsyncSync', 'closeSync'] as const)(
  'the disk is full at %s: no folder',
  async (step) => {
    const { order } = await found();
    const end = diskSteps([step], () => {
      throw Object.assign(new Error('made up'), { code: 'ENOSPC' });
    });
    onTestFinished(end);
    const downloaded = await downloadRelease(order);
    end();
    expect(downloaded).toEqual({ ok: false, why: 'not_stored', code: 'ENOSPC' });
    expect(await filesIn(order.into)).toEqual([]);
  },
);

test('says so if the folder to load into is not there', async () => {
  const { github, order } = await found();
  github.asked.length = 0;
  const into = join(order.into, 'gone');
  expect(await downloadRelease({ ...order, into })).toEqual({
    ok: false,
    why: 'not_stored',
    code: 'ENOENT',
  });
  expect(github.asked).toEqual([]);
});

test('two at once get a folder each', async () => {
  const { order } = await found();
  const both = await Promise.all([downloadRelease(order), downloadRelease(order)]);
  expect(both).toMatchObject([{ ok: true }, { ok: true }]);
  expect(await filesIn(order.into)).toHaveLength(2);
});

test('a file that is called like the manifest does not take its place', async () => {
  const { github, order } = await found();
  const { release } = order;
  const [one] = release.manifest.files;
  expect.assert(one !== undefined);
  const manifest = { ...release.manifest, files: [{ ...one, name: 'manifest.json' }] };
  github.put('v3.0.0-rc.3', { 'manifest.json': bytesOf('console.log("fluxd");\n') });
  const downloaded = await downloadRelease({ ...order, release: { ...release, manifest } });
  expect(downloaded).toEqual({ ok: false, why: 'not_stored', code: 'EEXIST' });
  expect(await filesIn(order.into)).toEqual([]);
});
