import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { basename, join } from 'node:path';
import type { TestContext } from 'node:test';

import { requiredChecks } from '../../../scripts/release/required-checks.ts';
import type { Certificate } from './certificate.ts';
import { stored, type Stored } from './stored.ts';

export interface PretendGitHub {
  readonly address: string;
  readonly port: number;
  readonly stored: Stored;
  // Its folder, for the pretend `gh`.
  readonly kept: string;
}

const files = '/Musqet-Rich/flux/releases/download/';

// What everybody can ask: the list and the files, of published releases only. Like GitHub it sends
// whoever wants a file on to another address.
const answer = (github: Stored, asked: IncomingMessage, to: ServerResponse): void => {
  const { pathname, searchParams } = new URL(asked.url ?? '', 'https://github.com');
  const all = github.releases().filter(({ draft }) => !draft);
  if (pathname === '/repos/Musqet-Rich/flux/releases') {
    const [page, many] = [Number(searchParams.get('page')), Number(searchParams.get('per_page'))];
    to.end(JSON.stringify(all.slice((page - 1) * many, page * many)));
    return;
  }
  const [, kind, tag = '', name = ''] =
    /^\/(kept|Musqet-Rich\/flux\/releases\/download)\/([\w.-]+)\/([\w.-]+)$/u.exec(pathname) ?? [];
  const file = join(github.assets(tag), basename(name));
  if (kind === undefined || !all.some((one) => one.tag_name === tag) || !existsSync(file)) {
    to.writeHead(404).end('Not Found');
  } else if (kind === 'kept') to.end(readFileSync(file));
  else to.writeHead(302, { location: pathname.replace(files, '/kept/') }).end();
};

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
