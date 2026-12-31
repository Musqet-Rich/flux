import fs, { type PathLike } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';
import { onTestFinished, vi } from 'vitest';

const end = (): void => {
  vi.restoreAllMocks();
  syncBuiltinESMExports();
};

// What is written, flushed and named meanwhile, by the names of the files. Node writes a whole file with
// its own `writeSync`, and maybe in pieces, so writes of one file in a row are one step.
export const flushedIn = async (folder: string, act: () => unknown): Promise<string[]> => {
  const steps: string[] = [];
  const names = new Map<number, string>();
  const nameOf = (path: PathLike): string => (path === folder ? 'folder' : basename(String(path)));
  const wrote = (file: number | PathLike): void => {
    const step = `write ${typeof file === 'number' ? (names.get(file) ?? '?') : nameOf(file)}`;
    if (steps.at(-1) !== step) steps.push(step);
  };
  const { openSync, writeFileSync, writeSync, fsyncSync, renameSync } = fs;
  const { link } = fs.promises;
  vi.spyOn(fs, 'openSync').mockImplementation((path, ...more) => {
    const file = openSync(path, ...more);
    names.set(file, nameOf(path));
    return file;
  });
  vi.spyOn(fs, 'writeFileSync').mockImplementation((file, ...more) => {
    writeFileSync(file, ...more);
    wrote(file);
  });
  vi.spyOn(fs, 'writeSync').mockImplementation((file: number, ...more: unknown[]) => {
    const count = Reflect.apply(writeSync, fs, [file, ...more]) as number;
    wrote(file);
    return count;
  });
  vi.spyOn(fs, 'fsyncSync').mockImplementation((file) => {
    fsyncSync(file);
    steps.push(`flush ${names.get(file) ?? '?'}`);
  });
  vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
    renameSync(from, to);
    steps.push(`name ${nameOf(to)}`);
  });
  vi.spyOn(fs.promises, 'link').mockImplementation(async (from, to) => {
    await link(from, to);
    steps.push(`name ${nameOf(to)}`);
  });
  onTestFinished(end);
  syncBuiltinESMExports();
  await act();
  end();
  return steps;
};
