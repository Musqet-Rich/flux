import { once } from 'node:events';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

import { requiredChecks } from '../../../scripts/release/required-checks.ts';
import { answer } from './answer-as-github.ts';
import type { Certificate } from './certificate.ts';
import { stored, type Stored } from './stored.ts';

export interface PretendGitHub {
  readonly address: string;
  readonly port: number;
  readonly stored: Stored;
  // Its folder, for the pretend `gh`.
  readonly kept: string;
}

// A GitHub on this machine, which has one release of V2 and whatever `gh` brings to it.
export const pretendGitHub = async (
  t: TestContext,
  folder: string,
  { key, certificate }: Certificate,
): Promise<PretendGitHub> => {
  const kept = join(folder, 'github');
  mkdirSync(kept);
  const github = stored(kept);
  const v2 = { tag_name: 'v2.0.4', name: 'v2.0.4', body: '', draft: false, prerelease: false };
  github.write([{ ...v2, latest: true, html_url: 'https://github.com/pretend/v2.0.4' }]);
  github.writeChecks(requiredChecks.map((name) => ({ name, conclusion: 'success' })));

  const tls = { key: readFileSync(key), cert: readFileSync(certificate) };
  const server = createServer(tls, (asked, to) => {
    answer(github, asked, to);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const { port } = server.address() as AddressInfo;
  return { address: `https://127.0.0.1:${String(port)}`, port, stored: github, kept };
};
