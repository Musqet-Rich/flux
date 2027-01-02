import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';

export type OnFinished = (end: () => Promise<void>) => void;

// A folder of its own for one test, in the system's temp folder, gone when the test ends. A test that
// runs beside others gives the `onTestFinished` of its own context, a whole file its `afterAll`.
export const tempFolder = async (onFinished: OnFinished = onTestFinished): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), 'fluxd-test-'));
  onFinished(() => rm(folder, { recursive: true, force: true }));
  return folder;
};

export const filesIn = (folder: string): Promise<string[]> => readdir(folder);
