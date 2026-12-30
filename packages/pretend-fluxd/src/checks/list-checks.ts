import { entryKinds, repoName } from '@flux/protocol';

import { must } from './must.ts';
import { searchChecks } from './search-checks.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

const section = '2-messages-versions, 2.4';

// What the first screen lives on, and searching from it.
export const listChecks: readonly SharedCheck[] = [
  sharedCheck(
    { section: '1-log, 3.3', name: 'the list has a line for a session, with what an app needs' },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await app.begin('Hello');
      const row = await app.row(session);
      must(row.owner === bench.box && row.term === 1, 'the box it was opened on owns it');
      must(row.title === 'A shared check' && row.agent === bench.agent, 'it is as it was opened');
      must(typeof row.state?.run === 'string', 'it has a state');
      must(row.active > 0, 'it says when something last happened');
    },
  ),

  sharedCheck(
    { section: '1-log, 3.3', name: 'the list says what the operator did with a session' },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('Hello');
      const change = { kind: 'session.mark', session, stamp: null } as const;
      await app.ask('value.set', { ...change, body: { name: 'title', value: 'Another' } });
      await app.ask('value.set', {
        ...change,
        body: { name: 'place', value: { place: 'settled' } },
      });
      const deleted = { deleted: true };
      await app.ask('value.set', { ...change, kind: 'session.deleted', body: deleted });
      const row = await app.row(session);
      must(row.title === 'Another', 'its title is the one it was given');
      must(row.place?.place === 'settled', 'it is where it was put');
      must(typeof row.deleted === 'number', 'it says when it was deleted');
    },
  ),

  sharedCheck(
    {
      section: '1-log, 3.3',
      name: 'the line of a session that asks has its question, until it is answered',
    },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('Any question?');
      await app.rest(session, 1);
      const { state, asks } = await app.row(session);
      must(state?.why === 'question', 'it waits for an answer');
      must(typeof asks === 'string' && /^[^\n]{1,199}\?$/u.test(asks), 'its line has the question');
      await app.say(session, 'Go on');
      await app.rest(session, 2);
      const later = await app.row(session);
      must((later.asks ?? undefined) === undefined, 'it asks no more');
    },
  ),

  sharedCheck(
    { section, name: 'the values in force come once each, and nothing about sessions or push' },
    async ({ connect }) => {
      const app = await connect();
      const parts = await app.ask('values.list', {});
      const entries = app.read(parts.flatMap((part) => part.entries));
      const keys = entries.map((one) => entryKinds.valueKey(one));
      must(!keys.includes(undefined), 'each is a value');
      must(new Set(keys).size === keys.length, 'only the one in force is given');
      must(!entries.some(({ session }) => session !== undefined), 'none is about a session');
      must(!entries.some(({ kind }) => kind.startsWith('push.')), 'no key or address is given');
    },
  ),

  sharedCheck(
    { section, name: 'the values say what each box is, and which are awake' },
    async ({ bench, connect }) => {
      const app = await connect();
      const parts = await app.ask('values.list', {});
      const boxes = parts.flatMap((part) => part.boxes);
      must(boxes.filter(({ box }) => box === bench.box).length === 1, 'each box is there once');
      const here = boxes.find(({ box }) => box === bench.box);
      must(here?.awake === true, 'the connected one is awake');
      must(typeof here.last === 'number', 'it says when it was last heard from');
      const info = app
        .read(parts.flatMap((part) => part.entries))
        .find((one) => one.kind === 'box.info' && one.log.startsWith(bench.box));
      must(info?.kind === 'box.info', 'there is a box.info of it');
      const [hello] = app.frames;
      must(hello?.type === 'hello', 'the first frame is a hello');
      must(info.body.version === hello.version, 'it has the version that the hello gave');
      const isSame = info.body.features.toSorted().join() === hello.features.toSorted().join();
      must(isSame, 'it has the features that the hello gave');
    },
  ),

  sharedCheck(
    {
      section: '2-messages-versions, 2.4',
      name: 'a box says which repos it has, each by a name that holds no address',
    },
    async ({ connect }) => {
      const app = await connect();
      const repos = (await app.ask('box.repos', {})).flatMap((part) => part.repos);
      const remotes = repos.flatMap(({ repo: { remote } }) =>
        typeof remote === 'string' ? [remote] : [],
      );
      must(
        remotes.every((remote) => repoName.isName(remote)),
        'a remote is only host and path',
      );
      must(
        repos.every(({ folder }) => folder.startsWith('/')),
        'each has the folder that it is in',
      );
    },
  ),
  ...searchChecks,
];
