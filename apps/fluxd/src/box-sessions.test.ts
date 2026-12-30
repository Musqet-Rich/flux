import { expect, test, vi } from 'vitest';

import { deletedSession } from '../test/deleted-session.ts';
import { person, removed } from '../test/people.ts';
import { rounds } from '../test/rounds.ts';
import { secret, sessionsWorld } from '../test/sessions-world.ts';
import { DiskFullError } from './log/disk-full-error.ts';
import type { Draft, LogStore } from './log/log-store.ts';
import { logs } from './log/test/logs.ts';

const wrong = (): never => {
  throw new TypeError(secret);
};

// A log that refuses what holds this text.
const refusing =
  (store: LogStore, bad: string): LogStore['append'] =>
  (drafts) =>
    JSON.stringify(drafts).includes(bad) ? refuse(drafts) : store.append(drafts);

// A log in which the queue of this session cannot be read.
const hiding =
  (store: LogStore, bad: string | undefined): LogStore['queue'] =>
  (session) =>
    session === bad ? wrong() : store.queue(session);

const refuse = (drafts: readonly Draft[]): never => {
  throw new TypeError(JSON.stringify(drafts));
};

test('a command is done as soon as it is in the log, and what waited at the start too', async () => {
  const { store, run, order, opened } = await sessionsWorld();
  store.append([order()[1]]);
  run();
  expect(await opened()).toHaveLength(1);
  store.append([order()[1]]);
  expect(await opened()).toHaveLength(2);
});

test('it begins only once whoever wrote the command is done', async () => {
  const { store, run, order } = await sessionsWorld();
  run();
  const [id, draft] = order();
  store.append([draft]);
  expect(store.results(id)).toEqual([]);
});

test('one that has started already is not done again', async () => {
  const { store, run, order, opened, results } = await sessionsWorld();
  const [id, draft] = order();
  store.append([draft, { kind: 'command.result', body: { id, state: 'started' } }]);
  run();
  expect(await opened()).toEqual([]);
  // Nobody knows how far it came.
  expect(results(id)).toEqual(['started', 'failed']);
});

test('a command of an app that was removed, or is said to be, is left alone', async () => {
  const { box, store, run, order, opened } = await sessionsWorld();
  const { members } = box;
  const [app, doubted] = [await person(), await person()];
  const [one, other] = [await person(), await person()];
  await members.add({ key: app.key, type: 'app' });
  await members.add({ key: doubted.key, type: 'app' });
  await members.add({ key: one.key, type: 'full' });
  await members.add({ key: other.key, type: 'full' });
  members.remove(app.id);
  // Two that throw each other out, so what they say of others is not believed either.
  await members.take([
    { from: one.id, texts: [removed(other), removed(doubted)] },
    { from: other.id, texts: [removed(one)] },
  ]);
  expect(members.standing(doubted.id)).toBe('dispute');
  run();
  store.append([order({ by: `app:${app.id}` })[1], order({ by: `app:${doubted.id}` })[1]]);
  expect(await opened()).toEqual([]);
  // That settles it, and nothing new comes into the log.
  members.remove(one.id);
  expect(members.standing(doubted.id)).toBe('served');
  expect(await opened()).toHaveLength(1);
});

test('a command that another box took counts while that is a full member', async () => {
  const { box, store, run, order, opened } = await sessionsWorld();
  const [full, limited, gone] = [await person(), await person(), await person()];
  await box.members.add({ key: full.key, type: 'full' });
  await box.members.add({ key: limited.key, type: 'limited' });
  await box.members.add({ key: gone.key, type: 'full' });
  box.members.remove(gone.id);
  run();
  const stranger = await person();
  for (const { id } of [limited, gone, stranger]) {
    store.take([logs.writer(id).text('command', order()[1].body)]);
  }
  expect(await opened()).toEqual([]);
  logs.give(store, logs.writer(full.id).text('command', order()[1].body));
  expect(await opened()).toHaveLength(1);
});

test('a full disk is said once, and again only after there was room', async () => {
  const { store, run, order, opened, warnings } = await sessionsWorld();
  const append = vi.fn<LogStore['append']>(() => {
    throw new DiskFullError(new Error(secret));
  });
  run({ store: { ...store, append } });
  store.append([order()[1], order()[1]]);
  expect(await opened()).toEqual([]);
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).toMatch(/^the disk is full/u);
  append.mockImplementation(store.append);
  store.append([{ kind: 'setting', body: { name: 'settle-after', value: 5 } }]);
  expect(await opened()).toHaveLength(2);
  append.mockImplementation(() => {
    throw new DiskFullError(new Error(secret));
  });
  store.append([order()[1]]);
  await opened();
  expect(warnings).toHaveLength(2);
  expect(warnings[1]).toBe(warnings[0]);
});

test('whatever goes wrong is said without a word of what it was about', async () => {
  const { store, run, order, opened, warnings } = await sessionsWorld();
  const openCommands = vi.fn<LogStore['openCommands']>(store.openCommands);
  run({ store: { ...store, append: refuse, openCommands } });
  store.append([order()[1]]);
  await opened();
  openCommands.mockImplementation(() => {
    throw new TypeError(secret);
  });
  store.append([order()[1]]);
  await opened();
  expect(warnings).toHaveLength(1);
  expect(warnings[0]).not.toContain(secret);
});

test('trouble with a session that ran is said, and the next step is tried', async () => {
  const { store, run, order, opened, warnings } = await sessionsWorld();
  const reading = vi.fn<() => void>();
  const values: LogStore['values'] = (kind, session) => {
    reading();
    return store.values(kind, session);
  };
  run({ store: { ...store, values } });
  store.append([order()[1]]);
  await opened();
  reading.mockImplementation(() => {
    throw new TypeError(secret);
  });
  store.append([{ kind: 'setting', body: { name: 'settle-after', value: 5 } }]);
  await opened();
  expect(warnings).toEqual([expect.stringMatching(/^a step of a session went wrong/u)]);
  reading.mockReset();
  store.append([order()[1]]);
  expect(await opened()).toHaveLength(2);
});

test('a trouble is said again once a step has gone well in between, and not before', async () => {
  const { store, run, order, opened, warnings } = await sessionsWorld();
  const append = vi.fn<LogStore['append']>(refuse);
  run({ store: { ...store, append } });
  const next = async (): Promise<number> => {
    store.append([order()[1]]);
    await opened();
    return warnings.length;
  };
  expect([await next(), await next()]).toEqual([1, 1]);
  append.mockImplementation(store.append);
  expect(await next()).toBe(1);
  append.mockImplementation(refuse);
  expect([await next(), await next()]).toEqual([2, 2]);
});

test('a look that finds nothing to do does not have the same trouble said again', async () => {
  const { store, run, order, opened, warnings } = await sessionsWorld();
  const openCommands = vi.fn<LogStore['openCommands']>(store.openCommands);
  run({ store: { ...store, openCommands } });
  const next = async (): Promise<number> => {
    store.append([{ kind: 'setting', body: { name: 'settle-after', value: 5 } }]);
    await opened();
    return warnings.length;
  };
  store.append([order()[1]]);
  expect(await opened()).toHaveLength(1);
  openCommands.mockImplementationOnce(wrong);
  expect([await next(), await next()]).toEqual([1, 1]);
  openCommands.mockImplementationOnce(wrong);
  expect(await next()).toBe(1);
});

test('one command that goes wrong each time is said once, however well the others go', async () => {
  const { store, run, order, opened, warnings } = await sessionsWorld();
  const [bad, draft] = order();
  run({ store: { ...store, append: refusing(store, bad) } });
  store.append([draft]);
  await opened();
  for (const more of [1, 2, 3]) {
    store.append([order()[1]]);
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    expect(await opened()).toHaveLength(more);
  }
  expect(warnings).toHaveLength(1);
});

test('a session that can never be read is said once, and the others go on', async () => {
  const { store, run, order, opened, warnings } = await sessionsWorld();
  const close = run();
  store.append([order()[1]]);
  await opened();
  await close();
  const [bad] = store.values('session.created').map(({ session }) => session);
  run({ store: { ...store, queue: hiding(store, bad) } });
  for (const more of [2, 3, 4]) {
    store.append([order()[1]]);
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    expect(await opened()).toHaveLength(more);
  }
  expect(warnings).toHaveLength(1);
});

test('a box that somebody says was removed goes on with what its own apps ask', async () => {
  const { box, store, run, order, opened } = await sessionsWorld();
  const [one, other] = [await person(), await person()];
  await box.members.add({ key: one.key, type: 'full' });
  await box.members.add({ key: other.key, type: 'full' });
  await box.members.take([
    { from: one.id, texts: [removed(other), removed(box)] },
    { from: other.id, texts: [removed(one)] },
  ]);
  expect(box.members.standing(box.id)).toBe('dispute');
  run();
  store.append([order()[1]]);
  expect(await opened()).toHaveLength(1);
});

test('a cancel comes too late for a command that has started', async () => {
  const { store, run, order, opened } = await sessionsWorld();
  const [id, draft] = order();
  const [cancel, late] = order({ name: 'cancel', args: { command: id } });
  store.append([draft, { kind: 'command.result', body: { id, state: 'started' } }, late]);
  run();
  await opened();
  expect(store.results(cancel)[0]?.body).toMatchObject({
    state: 'done',
    answer: { inTime: false },
  });
});

test('once it is closed it does nothing more, and its agents are gone', async () => {
  const { store, run, order, opened, results } = await sessionsWorld();
  const close = run();
  store.append([order()[1]]);
  await opened();
  const [late, draft] = order();
  store.append([draft]);
  await close();
  const [later, other] = order();
  store.append([other]);
  await opened();
  expect([...results(late), ...results(later)]).toEqual([]);
});

test('a session that cannot be erased is told in words of its own', async () => {
  const { box, store, run, opened, warnings } = await sessionsWorld();
  const session = `${box.id}-${deletedSession.uuid(1)}`;
  store.append([...deletedSession.entries(session, 'x'), deletedSession.mark(session, true)]);
  const week = 7 * 24 * 60 * 60 * 1000;
  let time = 1000 + week;
  run({ store: { ...store, toErase: () => [session] }, now: () => time, forget: wrong });
  await rounds();
  time += 60 * 60 * 1000;
  store.append([deletedSession.mark(session, true)]);
  await vi.waitFor(() => {
    expect(warnings).toEqual([expect.stringMatching(/^a session that was deleted 7 days ago/u)]);
  });
  expect(await opened()).toHaveLength(1);
});
