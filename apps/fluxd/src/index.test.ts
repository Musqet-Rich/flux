// @full-writes
import { chmodSync, copyFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { bundledFluxd } from '../test/bundled-fluxd.ts';
import type { Running } from '../test/fluxd-program.ts';
import { fluxdAt } from '../test/fluxd-program.ts';
import { plainBox } from '../test/plain-box.ts';
import { type RealRelay, realRelay } from '../test/real-relay.ts';
import { filesIn, tempFolder } from '../test/temp-folder.ts';

const file = await bundledFluxd();
const program = fluxdAt(file);

let home = '';
let folder = '';
beforeEach(async () => {
  home = await tempFolder();
  folder = join(home, 'data');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const fluxd = (...args: readonly string[]): Running => program.run(home, folder, ...args);
const typed = (line: string): Running => program.typed(home, folder, line);
const isStarted = async (running: Running): Promise<Running> => {
  await running.until('data folder');
  return running;
};
const started = (): Promise<Running> => isStarted(fluxd());
// At a relay that is there, which a link needs.
const startedAt = ({ url }: RealRelay): Promise<Running> =>
  isStarted(program.atRelay(home, folder, url.origin));

test.each(['SIGINT', 'SIGTERM'] as const)('runs until %s, and ends cleanly', async (signal) => {
  const { child, ended } = await started();
  expect(await fluxd('members').ended).toMatchObject({ code: 0, error: '' });
  child.kill(signal);
  const { code, out, error } = await ended;
  expect({ code, error }).toEqual({ code: 0, error: '' });
  expect(out).toMatch(/^fluxd, protocol 3, data folder .*data\n$/u);
  expect(await filesIn(folder)).not.toContain('terminal.sock');
});

test('ends cleanly while somebody is pairing, and never writes the link itself', async () => {
  const { child, ended } = await startedAt(await realRelay());
  const pair = typed('fluxd pair');
  await pair.until('Ctrl-C');
  child.kill('SIGTERM');
  const { code, out, error } = await ended;
  expect({ code, error }).toEqual({ code: 0, error: '' });
  expect(out).not.toContain('#');
  expect((await pair.ended).out).toContain('the line to the fluxd that runs broke');
});

test('a second one on the same folder is refused in plain words, and the first goes on', async () => {
  await started();
  const second = await fluxd().ended;
  expect(second).toMatchObject({ code: 1, out: '' });
  expect(second.error).toMatch(/^fluxd: another fluxd is running on .*\. Stop it first.*\n$/u);
  expect(await fluxd('members').ended).toMatchObject({ code: 0, error: '' });
});

test('its box is set aside and put back only while it is stopped', async () => {
  const { child, ended } = await started();
  for (const command of ['aside', 'back']) {
    // oxlint-disable-next-line eslint/no-await-in-loop
    const { code, out, error } = await fluxd('data', command).ended;
    expect({ code, out }).toEqual({ code: 1, out: '' });
    expect(error).toMatch(/^fluxd: another fluxd is running on .*\n$/u);
  }
  child.kill('SIGTERM');
  await ended;
  expect(await fluxd('data', 'aside').ended).toMatchObject({ code: 0, error: '' });
  expect(await fluxd('data', 'back').ended).toMatchObject({ code: 0, error: '' });
  expect((await fluxd('data').ended).out).toContain('Nothing was set aside');
});

test.each([
  ['no data', {}],
  ['data of an earlier format', { 'data/data-format': '0\n', 'data/key': 'x' }],
  ['data of a later format', { 'data/data-format': '2\n', 'data/key': 'x' }],
  ['a move cut off', { 'data/moving': '{"out":"data.aside-1"}', 'data/key': 'x' }],
])('`--version` looks at nothing and takes no lock, with %s', async (_, files) => {
  const box = await plainBox();
  box.put(files);
  const all = (): string[] => readdirSync(box.around, { recursive: true, encoding: 'utf8' });
  const before = [box.files(), all()];
  const { code, out, error } = await program.run(box.around, box.folder, '--version').ended;
  expect({ code, error }).toEqual({ code: 0, error: '' });
  expect(out).toMatch(/^fluxd \d\S*, .+\n$/u);
  expect([box.files(), all()]).toEqual(before);
});

test('`--version` answers while another one has the folder', async () => {
  await started();
  expect(await fluxd('--version').ended).toMatchObject({ code: 0, error: '' });
});

const noneRuns =
  /fluxd: no fluxd is running on .*data\. Start one with `fluxd` and try again\.\r?\n$/u;

test('without a fluxd that runs it says how to start one, and makes nothing', async () => {
  const { code, error } = await fluxd('members').ended;
  expect(code).toBe(1);
  expect(error).toMatch(noneRuns);
  expect((await typed('fluxd pair').ended).out).toMatch(noneRuns);
  expect((await typed(`fluxd members remove ${'A'.repeat(22)}`).ended).out).toMatch(noneRuns);
  expect(await filesIn(home)).toEqual([]);
});

const pipes = [
  ['its input', 'yes yes | fluxd COMMAND'],
  ['its output', 'fluxd COMMAND | cat'],
  ['both', 'yes yes | fluxd COMMAND | cat'],
] as const;
test.each(
  pipes.flatMap(([what, line]) => [
    [what, line.replace('COMMAND', 'pair')],
    [what, line.replace('COMMAND', `members remove ${'A'.repeat(22)}`)],
  ]),
)('with a pipe for %s, it does not even begin: %s', async (_, line) => {
  await started();
  const { out } = await typed(line).ended;
  expect(out).toMatch(/^fluxd: this asks questions that only a person can answer\. .*\r?\n$/u);
});

test('the list of members works through a pipe', async () => {
  await started();
  expect((await typed('fluxd members < /dev/null | cat').ended).out).toMatch(
    /^this box, full box/u,
  );
});

test('the relay is shown through a pipe, and set only by a person', async () => {
  await started();
  const shown = await typed('fluxd relay < /dev/null | cat').ended;
  expect(shown.out).toContain('The relay of this box is http://127.0.0.1:9');
  const { code, error } = await fluxd('relay', 'clear').ended;
  expect(code).toBe(1);
  expect(error).toContain('only a person can answer');
});

test('after a kill the commands say that none runs, and the next one starts', async () => {
  const { child, ended } = await started();
  child.kill('SIGKILL');
  await ended;
  expect(await filesIn(folder)).toContain('terminal.sock');
  expect((await fluxd('members').ended).error).toContain('no fluxd is running');
  await started();
  expect(await fluxd('members').ended).toMatchObject({ code: 0, error: '' });
});

test('Ctrl-C at `fluxd pair` ends the pairing, and the next one can open', async () => {
  const relay = await realRelay();
  await startedAt(relay);
  const first = typed('fluxd pair');
  expect(await first.until('Ctrl-C')).toContain(`through the relay ${relay.url.origin}\r\n`);
  first.child.stdin.write('\u0003');
  await first.ended;
  expect(await typed('fluxd pair').until('Ctrl-C')).toContain(`${relay.url.origin}/#`);
});

test('only a person can update it, and one from a checkout says that it is one', async () => {
  await started();
  const piped = await fluxd('update').ended;
  expect(piped).toMatchObject({ code: 1, out: '' });
  expect(piped.error).toContain('only a person at a terminal can update fluxd');
  const { code, out } = await typed('fluxd update').ended;
  expect(code).toBe(1);
  expect(out).toContain('it was not updated, and goes on as it is.');
  vi.stubEnv('FLUXD_SESSION', 'one');
  const agent = await typed('fluxd update --now').ended;
  expect(agent.code).toBe(1);
  expect(agent.out).toContain('an agent cannot update fluxd.');
});

test('what is no command gets the list of them', async () => {
  const { code, out, error } = await fluxd('fly').ended;
  expect({ code, out }).toEqual({ code: 2, out: '' });
  expect(error).toContain('fluxd members remove <id>');
});

test('it runs without its relay, and says once in plain words that it is away', async () => {
  const { child, errors, ended } = await started();
  await vi.waitFor(() => {
    expect(errors()).toMatch(/^fluxd: the relay cannot be reached\. .*\n$/u);
  });
  expect(errors()).not.toContain('127.0.0.1');
  expect(await fluxd('members').ended).toMatchObject({ code: 0, error: '' });
  child.kill('SIGTERM');
  expect(await ended).toMatchObject({ code: 0, error: '' });
});

const startAndStop = async (): Promise<string> => {
  const { child, ended } = await started();
  child.kill('SIGTERM');
  return (await ended).error;
};

test('says in one line that others could read the key, and only once', async () => {
  expect(await startAndStop()).toBe('');
  chmodSync(folder, 0o755);
  chmodSync(join(folder, 'key'), 0o644);
  expect(await startAndStop()).toMatch(/^fluxd: the key in .* could be read by other users .*\n$/u);
  expect(await startAndStop()).toBe('');
});

test('an installed one marks its data folder, and a build from a checkout keeps out of it', async () => {
  const versions = join(home, 'program', 'versions', '3.0.0-rc.1');
  mkdirSync(versions, { recursive: true });
  const installed = join(versions, 'fluxd.mjs');
  copyFileSync(file, installed);
  writeFileSync(join(home, 'program', 'fluxd'), '');
  writeFileSync(join(home, 'program', 'in-force'), 'current 3.0.0-rc.1 24.11.0\n');
  const { child, until, ended } = fluxdAt(installed).run(home, folder);
  await until('data folder');
  child.kill('SIGTERM');
  expect(await ended).toMatchObject({ code: 0, error: '' });
  const other = await fluxd().ended;
  expect(other).toMatchObject({ code: 1, out: '' });
  expect(other.error).toContain('is the data of the installed fluxd');
});
