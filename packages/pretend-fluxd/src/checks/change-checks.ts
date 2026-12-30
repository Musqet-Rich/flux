import type { Requests } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { Bench } from './bench.ts';
import type { CheckApp } from './check-app.ts';
import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

type Lines = Requests['diff.file']['result'];

const linesOf = async (app: CheckApp, params: Requests['diff.file']['params']): Promise<Lines> => {
  const parts = await app.ask('diff.file', params);
  const [first] = parts;
  must(first !== undefined, 'there is always a part');
  return { ...first, pieces: parts.flatMap(({ pieces }) => pieces) };
};

const count = ({ pieces }: Lines, sign: string): number =>
  pieces.flatMap(({ lines }) => lines).filter((line) => line.startsWith(sign)).length;

const inChangedRepo = async (app: CheckApp, { box, agent, changed }: Bench): Promise<string> => {
  must(changed !== undefined, 'the bench has a repo in which something has changed');
  const repo = { box, folder: await changed() };
  const args = { agent, title: 'Changes', message: { text: 'Hello' }, repo };
  const { answer } = await app.result(await app.command(box, 'session.open', args));
  must(commands.isAnswer('session.open', answer), 'a session opens in a repo of the box');
  return answer.session;
};

const section = '2-messages-versions, 2.4';

export const changeChecks: readonly SharedCheck[] = [
  sharedCheck(
    { section, name: 'the files that a session has changed are listed, and the lines of each' },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await inChangedRepo(app, bench);
      const parts = await app.ask('diff.list', { session });
      const files = parts.flatMap((part) => part.files);
      const paths = files.map(({ path }) => path);
      must(files.length > 0, 'something has changed');
      must(paths.join('\n') === [...new Set(paths)].toSorted().join('\n'), 'by path, each once');
      must(parts[0]?.since === undefined, 'in a folder that is no copy it is since no branch');
      const each = files.map(async ({ path, kind, was, added, removed, binary }) => {
        const lines = await linesOf(app, { session, path, was });
        must(lines.file.path === path && lines.file.kind === kind, 'it is the file of the list');
        must(lines.file.was === was && lines.file.binary === binary, 'it is said to be the same');
        const isAll = lines.cut !== true && added !== undefined;
        must(!isAll || count(lines, '+') === added, 'the new lines are as many as the list says');
        must(!isAll || count(lines, '-') === removed, 'and those taken away');
      });
      await Promise.all(each);
    },
  ),

  sharedCheck(
    { section, name: 'only a changed file of a session in a repo can be read' },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await inChangedRepo(app, bench);
      const code = async (method: string, params: object): Promise<string> =>
        (await app.refusal(method, params)).code;
      const paths = ['no such file', '../outside', '/etc/hosts', '.'];
      const codes = await Promise.all(
        paths.map(async (path) => code('diff.file', { session, path })),
      );
      must(new Set(codes).size === 1, `each is refused in the same way, and not ${codes.join()}`);
      must(codes[0] === 'not_found', `the code is not_found, and not ${codes[0] ?? ''}`);
      const none = await app.begin('Hello');
      must((await code('diff.list', { session: none })) === 'no_repo', 'one in no repo says so');
      const asked = { session: none, path: 'a' };
      must((await code('diff.file', asked)) === 'no_repo', 'for a file as well');
      const nobody = `${bench.box}-nobody`;
      must((await code('diff.list', { session: nobody })) === 'not_found', 'nobody has none');
    },
  ),
];
