import { existsSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename, join } from 'node:path';

import type { Stored } from './stored.ts';

const files = '/Musqet-Rich/flux/releases/download/';

// What everybody can ask: the list and the files, of published releases only. Like GitHub it sends
// whoever wants a file on to another address.
export const answer = (github: Stored, asked: IncomingMessage, to: ServerResponse): void => {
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
