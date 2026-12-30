// @full-writes
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, expect, test, vi } from 'vitest';

import type { Person } from '../../test/people.ts';
import { added, person, removed } from '../../test/people.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { DamagedListError } from './damaged-list-error.ts';
import type { Members } from './members.ts';
import { members } from './members.ts';
import type { MembersFile } from './members-file.ts';
import { membersFile } from './members-file.ts';
import { NotAMemberError } from './not-a-member-error.ts';
import { NotStoredError } from './not-stored-error.ts';

const [b, a, c, t, app] = await Promise.all([person(), person(), person(), person(), person()]);

let path = '';
let time = 0;
const warn = vi.fn<(sentence: string) => void>();
let file: MembersFile;
let store: Members;

const open = async (): Promise<void> => {
  file = membersFile(path);
  store = await members(file, b.id, path, () => time, warn);
};
const reopen = async (): Promise<void> => {
  store.close();
  await open();
};

beforeEach(async () => {
  path = join(await tempFolder(), 'members.db');
  time = 100;
  const first = membersFile(path);
  first.begin(b.id, { text: added(b, b), heard: 100 });
  first.close();
  await open();
  for (const one of [a, c, t]) {
    // eslint-disable-next-line no-await-in-loop -- in this order
    await store.add({ key: one.key, type: 'full' });
  }
  return () => {
    store.close();
  };
});

// What is passed on of it to a full box.
const bring = async (from: Person, ...texts: readonly unknown[]): Promise<string[]> =>
  (await store.take([{ from: from.id, texts }])).for(b.id);
const now = (...people: readonly Person[]): string[] => people.map(({ id }) => store.standing(id));

test('adds a member through this box, with the name it gave itself', async () => {
  const [text = ''] = (await store.add({ key: app.key, type: 'app', name: 'Phone' })).for(b.id);
  expect(JSON.parse(text)).toEqual({
    kind: 'add',
    id: app.id,
    type: 'app',
    key: app.key,
    time: 100,
    through: b.id,
    name: 'Phone',
  });
  await reopen();
  expect(store.all().find(({ id }) => id === app.id)).toMatchObject({
    name: 'Phone',
    standing: 'served',
    heard: 100,
  });
});

test.each(['', 'x'.repeat(201), 'x'.repeat(20_000), undefined])(
  'a name that cannot be shown is left out',
  async (name) => {
    await store.add({ key: app.key, type: 'app', name });
    expect(store.all().at(-1)).toMatchObject({ id: app.id });
    expect(store.all().at(-1)).not.toHaveProperty('name');
  },
);

test('what is no member is not added', async () => {
  await expect(store.add({ key: 'short', type: 'app' })).rejects.toThrow('bad_key');
  expect(() => store.remove('short')).toThrow(NotAMemberError);
  expect(() => store.remove(b.id)).toThrow(NotAMemberError);
  expect(now(b)).toEqual(['served']);
});

test('keeps and gives on the exact text, and each only once', async () => {
  const texts = [added(app, a).replace('{', '{ "later" : [1.50],  '), '{"kind":"vouch","for":"x"}'];
  expect(await bring(a, ...texts, ...texts)).toEqual(texts);
  expect(await bring(c, ...texts)).toEqual([]);
  await reopen();
  expect(store.listFor(a.id).records.slice(-2)).toEqual(texts);
});

test('an add whose id is not made from its key lets nobody in', async () => {
  const { pair } = await person();
  const forged = [
    added({ ...a, key: pair.publicKey }, a),
    added({ ...app, key: pair.publicKey }, a),
    'no record',
    5,
    'x'.repeat(16_385),
  ];
  expect(await bring(a, ...forged)).toEqual([]);
  expect(now(app)).toEqual(['stranger']);
});

test('a removal counts at once, for good, and after a restart', async () => {
  expect(await bring(a, removed(t))).toEqual([removed(t)]);
  expect(now(t)).toEqual(['removed']);
  await expect(store.add({ key: t.key, type: 'full' })).rejects.toThrow('needs a new key');
  expect(now(t)).toEqual(['removed']);
  expect(store.listFor(t.id)).toEqual({ records: [] });
  await reopen();
  expect(now(t)).toEqual(['removed']);
});

test('a dispute outlives a restart, and only a removal at this box settles it', async () => {
  const both = [
    { from: a.id, texts: [removed(t)] },
    { from: t.id, texts: [removed(a), added(app, t)] },
  ];
  expect((await store.take(both)).isEmpty).toBe(true);
  await reopen();
  expect(now(a, t, app)).toEqual(['dispute', 'dispute', 'stranger']);
  await bring(c, removed(t));
  expect(now(a, t)).toEqual(['dispute', 'removed']);
  await reopen();
  expect(now(a, t)).toEqual(['dispute', 'removed']);
  store.remove(t.id);
  expect(now(a, t)).toEqual(['served', 'removed']);
  await reopen();
  expect(now(a, t)).toEqual(['served', 'removed']);
});

test('a removal at this box does not free one that another has named too', async () => {
  await store.take([
    { from: a.id, texts: [removed(t), removed(c)] },
    { from: t.id, texts: [removed(a)] },
    { from: c.id, texts: [removed(a)] },
  ]);
  store.remove(t.id);
  expect(now(a, c)).toEqual(['dispute', 'dispute']);
  store.remove(c.id);
  expect(now(a, c)).toEqual(['served', 'removed']);
});

test('what is under way when its bringer is removed does not count', async () => {
  const taking = bring(t, removed(a), added(app, t));
  store.remove(t.id);
  expect(await taking).toEqual([]);
  expect(now(a, app)).toEqual(['served', 'stranger']);
});

test('first heard of is by this clock, and neither a later record nor a restart moves it', async () => {
  const heard = (): number | undefined => store.all().find(({ id }) => id === app.id)?.heard;
  time = 500;
  await bring(a, added(app, a, { type: 'app', time: 7 }));
  time = 900;
  await bring(a, added(app, c, { type: 'app', time: 9000 }));
  time = 20;
  await bring(a, added(app, t, { type: 'app', time: 1 }));
  expect(heard()).toBe(500);
  await reopen();
  expect(heard()).toBe(500);
});

test('an app is told when this box first heard of each, and nobody else is', async () => {
  time = 700;
  await store.add({ key: app.key, type: 'app' });
  const { records, heard } = store.listFor(app.id);
  expect(heard).toEqual({ [b.id]: 100, [a.id]: 100, [c.id]: 100, [t.id]: 100, [app.id]: 700 });
  expect(records.join('\n')).not.toContain('heard');
  expect(store.listFor(a.id)).toEqual({ records });
});

test('a limited member gets the full boxes and what was removed, and no more', async () => {
  const limited = await person();
  await store.add({ key: limited.key, type: 'limited' });
  await store.add({ key: app.key, type: 'app' });
  await bring(a, '{"kind":"vouch"}');
  store.remove(t.id);
  const { records, ...rest } = store.listFor(limited.id);
  const got = records.map((text) => JSON.parse(text) as { kind: string; id: string });
  expect(got.map(({ kind, id }) => [kind, id])).toEqual([
    ['add', b.id],
    ['add', a.id],
    ['add', c.id],
    ['add', t.id],
    ['remove', t.id],
  ]);
  expect(rest).toEqual({});
  expect(store.listFor('x'.repeat(22))).toEqual({ records: [] });
});

test('new records go to each member as the whole list would, and to nobody else', async () => {
  const limited = await person();
  await store.add({ key: limited.key, type: 'limited' });
  const box = await person();
  const texts = [added(app, a, { type: 'app' }), added(box, a), '{"kind":"vouch"}', removed(t)];
  const news = await store.take([{ from: a.id, texts }]);
  expect(news.isEmpty).toBe(false);
  expect(news.for(c.id)).toEqual(texts);
  expect(news.for(limited.id)).toEqual([texts[1], texts[3]]);
  expect([t.id, 'x'.repeat(22)].map((id) => news.for(id))).toEqual([[], []]);
  // Whoever is removed before it is sent gets nothing.
  store.remove(c.id);
  expect(news.for(c.id)).toEqual([]);
});

test('a message with nothing new in it is over at once', async () => {
  await store.take([{ from: a.id, texts: [removed(t)] }]);
  const changed = vi.fn<() => void>();
  store.watch(changed);
  expect(await bring(a, removed(t), 'no record', 7)).toEqual([]);
  expect(changed).not.toHaveBeenCalled();
  expect(await bring(a, removed(c))).toEqual([removed(c)]);
  expect(changed).toHaveBeenCalledOnce();
});

test('whoever listens changes nothing about what is stored or said', async () => {
  const later = vi.fn<() => void>();
  store.watch(() => {
    throw new TypeError('the log is broken');
  });
  store.watch(later);
  await store.add({ key: app.key, type: 'app' });
  expect(later).toHaveBeenCalledOnce();
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('the log is broken'));
  readOnly(1);
  await expect(bring(a, removed(t))).rejects.toMatchObject({ removals: [removed(t)] });
  readOnly(0);
  expect(now(app, t)).toEqual(['served', 'removed']);
});

const room = (pages: number): void => {
  file.db.exec(`PRAGMA max_page_count = ${pages}`);
};

test('on a full disk a removal holds, nothing else counts, and it is stored later', async () => {
  const long = added(app, a, { name: 'x'.repeat(200) });
  const pad = `{"kind":"pad","x":"${'x'.repeat(16_000)}"}`;
  room(1);
  // With the removal, so that whoever is connected is told now.
  await expect(bring(a, long, pad, removed(t))).rejects.toMatchObject({
    name: 'NotStoredError',
    isFull: true,
    removals: [removed(t)],
  });
  expect(now(t, app)).toEqual(['removed', 'stranger']);
  room(1000);
  // The same again, as at the next connection.
  expect(await bring(a, removed(t))).toEqual([]);
  await reopen();
  expect(now(t, app)).toEqual(['removed', 'stranger']);
});

const readOnly = (is: 0 | 1): void => {
  file.db.exec(`PRAGMA query_only = ${is}`);
};

test('a dispute that cannot be stored holds, and is stored with the next change', async () => {
  readOnly(1);
  await expect(bring(a, removed(a), removed(t))).rejects.toMatchObject({ removals: [] });
  expect(now(a, t)).toEqual(['dispute', 'dispute']);
  readOnly(0);
  await store.take([]);
  await reopen();
  expect(now(a, t)).toEqual(['dispute', 'dispute']);
});

test('a dispute that is settled stays so, also if the disk was full then', async () => {
  await store.take([
    { from: a.id, texts: [removed(t)] },
    { from: t.id, texts: [removed(a)] },
  ]);
  readOnly(1);
  expect(() => store.remove(t.id)).toThrow(NotStoredError);
  expect(now(a, t)).toEqual(['served', 'removed']);
  readOnly(0);
  await store.take([]);
  await reopen();
  expect(now(a, t)).toEqual(['served', 'removed']);
});

test('one that cannot be added on a full disk is not a member', async () => {
  readOnly(1);
  await expect(store.add({ key: app.key, type: 'app' })).rejects.toThrow(NotStoredError);
  expect(now(app)).toEqual(['stranger']);
  readOnly(0);
  await store.add({ key: app.key, type: 'app' });
  expect(now(app)).toEqual(['served']);
});

test('a stored record that does not read stops the start', async () => {
  store.close();
  const other = new DatabaseSync(path);
  other.prepare('INSERT INTO records VALUES (?, 1)').run(added({ ...app, key: a.key }, a));
  other.close();
  await expect(open()).rejects.toThrow(DamagedListError);
  file.close();
  const mend = new DatabaseSync(path);
  mend.prepare('DELETE FROM records WHERE text LIKE ?').run(`%${app.id}%`);
  mend.close();
  await open();
});

test('removes and keeps many in one step on the disk, or none of them', async () => {
  const exec = vi.spyOn(DatabaseSync.prototype, 'exec');
  store.remove([a.id, c.id]);
  expect(exec.mock.calls.filter(([text]) => text === 'COMMIT')).toHaveLength(1);
  exec.mockRestore();
  expect(now(a, c, t)).toEqual(['removed', 'removed', 'served']);
  expect(() => store.remove([t.id, b.id])).toThrow(NotAMemberError);
  expect(() => store.keep([t.id, a.id])).toThrow(NotAMemberError);
  await reopen();
  expect(now(a, c, t)).toEqual(['removed', 'removed', 'served']);
});

test('no records are written for nobody', () => {
  const exec = vi.spyOn(DatabaseSync.prototype, 'exec');
  expect(store.keep([]).isEmpty).toBe(true);
  expect(exec).not.toHaveBeenCalled();
  exec.mockRestore();
});
