import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, onTestFinished, vi } from 'vitest';

import { tempFolder } from './temp-folder.ts';

const list = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>test</string>
<key>CFBundleIdentifier</key><string>invalid.example.flux-test</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
</dict></plist>`;

// It starts a program as a terminal would, which is not marked as an app's. Both go on until they
// are killed, or for a minute, should the test never get to that.
const code = `#!${process.execPath}
const { writeFileSync } = require('node:fs');
const wait = 'setTimeout(() => {}, 60_000)';
const env = { ...process.env, XPC_SERVICE_NAME: '0' };
const child = require('node:child_process').spawn(process.execPath, ['-e', wait], { env });
writeFileSync(__dirname + '/pids', process.pid + ' ' + child.pid + ' ');
eval(wait);
`;

export const isAlive = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

// Opens an app of its own on a Mac, as an agent with this environment would. Gives the numbers of
// the app and of what runs in it. Both are gone after the test.
export const openApp = async (env: Record<string, string>): Promise<number[]> => {
  const app = join(await tempFolder(), 'Test.app');
  const folder = join(app, 'Contents', 'MacOS');
  await mkdir(folder, { recursive: true });
  await writeFile(join(app, 'Contents', 'Info.plist'), list);
  await writeFile(join(folder, 'test'), code);
  await chmod(join(folder, 'test'), 0o755);
  await once(spawn('/usr/bin/open', ['-n', '-g', app], { env, stdio: 'ignore' }), 'exit');
  const pids = await vi.waitFor(
    async (): Promise<number[]> => {
      const text = await readFile(join(folder, 'pids'), 'utf8');
      // It can be there and still be empty. That would give 0, and to kill 0 is to kill all of one's
      // own process group: the tests and what runs them.
      expect(text).toMatch(/^[1-9]\d* [1-9]\d* $/u);
      return text.trimEnd().split(' ').map(Number);
    },
    { timeout: 10_000 },
  );
  onTestFinished(() => {
    for (const pid of pids.filter((one) => isAlive(one))) process.kill(pid, 'SIGKILL');
  });
  return pids;
};
