import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { leftovers } from '../session/leftovers.ts';
import { runsBeside } from './runs-beside.ts';

test('a program from this folder is found, but not the service, its own or those of agents', async () => {
  const versions = join(realpathSync.native(await tempFolder()), 'versions');
  const file = join(versions, 'one', 'fluxd.mjs');
  mkdirSync(join(versions, 'one'), { recursive: true });
  writeFileSync(file, 'process.stdin.resume(); console.log("runs");');
  const start = async (env: Record<string, string> = {}): Promise<number> => {
    const child = spawn(process.execPath, [file], {
      // Without the mark that this test has itself if an agent runs it.
      env: { ...process.env, [leftovers.marker]: undefined, ...env },
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    onTestFinished(() => {
      child.kill('SIGKILL');
    });
    await once(child.stdout, 'data');
    expect.assert(child.pid !== undefined);
    return child.pid;
  };
  const [service, typed] = await Promise.all([start(), start(), start(leftovers.environment('x'))]);
  expect(await runsBeside(versions, service)).toEqual([typed]);
  expect(await runsBeside(`${versions}/none`, service)).toEqual([]);
  // Another folder, whose name this one only begins with.
  expect(await runsBeside(versions.slice(0, -1), service)).toEqual([]);
});

// A Mac shows nobody the environment of its own programs, such as a shell.
test('what an agent started that shows no mark is spared too', async () => {
  const versions = join(realpathSync.native(await tempFolder()), 'versions');
  const inner = `['-e', 'process.stdin.resume(); console.log("runs")', '${versions}/one/fluxd.mjs']`;
  const outer = `
    const env = { ...process.env };
    delete env.${leftovers.marker};
    require('node:child_process').spawn(process.execPath, ${inner}, { env, stdio: ['pipe', 'inherit', 'ignore'] });
    process.stdin.resume();`;
  const agent = spawn(process.execPath, ['-e', outer], {
    env: { ...process.env, ...leftovers.environment('x') },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  onTestFinished(() => {
    agent.kill('SIGKILL');
  });
  await once(agent.stdout, 'data');
  // There is no service of that number.
  expect(await runsBeside(versions, -1)).toEqual([]);
});
