import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

import { bundle } from '../../apps/fluxd/test/bundle.ts';
import { madeRelease } from '../../apps/fluxd/test/made-release.ts';
import { installScript } from '../../scripts/install-script.ts';
import { thrownAwayMac } from './beside/thrown-away-mac.ts';

const node = '24.11.0';
const starterFile = join(import.meta.dirname, '../../apps/fluxd/src/service/starter.sh');

export interface OfferedRelease {
  // Types the line that installs it, with these variables. Its script goes to this computer for the files
  // and trusts the key of this test alone.
  readonly type: (
    env: NodeJS.ProcessEnv,
    platform?: NodeJS.Platform,
  ) => Promise<{ code: number | null; said: string }>;
}

const type = async (script: string, env: NodeJS.ProcessEnv): ReturnType<OfferedRelease['type']> => {
  const child = spawn('/bin/sh', { env });
  let said = '';
  const add = (part: string): void => {
    said += part;
  };
  child.stdout.setEncoding('utf8').on('data', add);
  child.stderr.setEncoding('utf8').on('data', add);
  child.stdin.end(script);
  await once(child, 'close');
  return { code: child.exitCode, said };
};

// A signed release of fluxd as it is now, under this version, at an address of this computer. `folder` is
// an empty one. Its fluxd and its starter have the real launchctl, and find
// systemd. `guard` stops on a machine that is not thrown away afterwards.
export const offeredRelease = async (
  t: TestContext,
  version: string,
  folder: string,
  guard = thrownAwayMac,
): Promise<OfferedRelease> => {
  guard();
  const [fluxd, installer, starter] = await Promise.all([
    bundle('src/index.ts', version, join(folder, 'fluxd')),
    bundle('test/install-entry.ts', version, join(folder, 'installer')),
    readFile(starterFile, 'utf8'),
  ]);
  const { key, trusted } = madeRelease.testKey();
  const files = new Map([
    ...madeRelease.files,
    ['fluxd.mjs', madeRelease.bytesOf(fluxd)] as const,
    ['starter.sh', madeRelease.bytesOf(starter)] as const,
  ]);
  const { manifest, signature } = madeRelease.signed(key, { version, files, node });
  const all = new Map([
    ...files,
    ['manifest.json', manifest] as const,
    ['manifest.json.sig', signature] as const,
  ]);
  const server = createServer(({ url = '' }, answer) => {
    const bytes = all.get(url.replace(`/v${version}/`, ''));
    if (bytes === undefined) answer.writeHead(404).end();
    else answer.end(bytes);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new TypeError('it has no port');
  const source = { list: '', files: `http://127.0.0.1:${String(address.port)}` };
  const script = installScript({ version, node, starter, installer });
  return {
    type: (env, platform = process.platform) =>
      type(script, {
        ...env,
        INSTALL_TEST: JSON.stringify({ version, source, keys: [trusted], platform }),
      }),
  };
};
