import { spawn } from 'node:child_process';
import { globSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// `pnpm run typecheck`: every part of the repository through tsc, a few side by side.

interface Part {
  name: string;
  options: string[];
}

const root = process.cwd();
// TypeScript gives out its package.json by name, but not its programs.
const tsc = fileURLToPath(new URL('bin/tsc', import.meta.resolve('typescript/package.json')));
// One of a large part takes a third of a gigabyte. More at once gains nothing: three parts are most
// of the work.
const atOnce = Math.min(3, availableParallelism());

const project = (folder: string): Part => ({
  name: folder,
  options: ['-p', join(root, folder), '--noEmit'],
});

// The packages are looked up, so that a new one is checked the day it lands. The apps come first, as
// they take the longest.
const packages = globSync('{apps,packages}/*/package.json', { cwd: root })
  .map((file) => dirname(file))
  .toSorted();
const waiting: Part[] = [
  ...packages.map((folder) => project(folder)),
  project('apps/app/test/relay'),
  project('.'),
  {
    // Its declarations as well, written out as its users would get them.
    name: 'packages/protocol, declarations',
    options: [
      '-p',
      join(root, 'packages/protocol'),
      '--noEmit',
      'false',
      '--emitDeclarationOnly',
      '--outDir',
      join(root, 'packages/protocol/node_modules/.tsc-dts'),
    ],
  },
];

const stopped = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    waiting.length = 0;
    process.exitCode = 1;
    stopped.abort();
  });
}

const run = async (options: string[]): Promise<{ code: number | null; said: string }> => {
  const child = spawn(process.execPath, [tsc, ...options], {
    signal: stopped.signal,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let said = '';
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    said += text;
  });
  const ended = Promise.withResolvers<number | null>();
  child.on('error', () => {
    ended.resolve(null);
  });
  child.on('close', ended.resolve);
  return { code: await ended.promise, said };
};

const check = async (): Promise<void> => {
  const part = waiting.shift();
  if (part === undefined) return;
  const { code, said } = await run(part.options);
  if (code !== 0) {
    process.exitCode = 1;
    console.log(`${part.name}: ${code === null ? 'tsc was ended' : 'has errors'}\n${said}`);
  }
  await check();
};

await Promise.all(Array.from({ length: atOnce }, async () => check()));
if (process.exitCode === undefined) console.log('Types are right.');
