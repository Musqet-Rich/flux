import { features, limits, settings } from '@flux/protocol';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { APP, BOX } from '../../test/box-log.ts';
import { say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { watchedAgent } from '../../test/watched-agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const GONE = `app:${'gone'.padEnd(22, '_')}`;
const OTHER = 'other-box'.padEnd(22, '_');
const agent = scriptedAgent(() => [say('Here.')]);
const message = { text: 'hello' };
const opening = { agent: 'claude', title: 'A title', message };

test('opening writes the session with its title, and answers with its id', async () => {
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  // Told only later, so that whoever hears of it cannot get in between two steps.
  expect(box.live).toEqual([]);
  expect(session.startsWith(`${BOX}-`)).toBe(true);
  expect(box.result(id)).toEqual({ id, state: 'done', code: null, answer: { session } });
  expect(box.bodies('session.created')).toEqual([{ ...opening, repo: null, reportsTo: null }]);
  await box.turns(session, 1);
});

test('the agent starts in the named folder, with what was chosen for the session', async () => {
  const { watched, starts } = watchedAgent(agent);
  const box = await runningBox(watched);
  const folder = join(box.folder, 'work');
  await mkdir(folder);
  const chosen = box.open('hello', { repo: { box: BOX, folder }, model: 'small', effort: 'low' });
  await box.turns(chosen.session, 1);
  const plain = box.open('hello');
  await box.turns(plain.session, 1);
  expect(starts).toMatchObject([
    { folder, model: 'small', effort: 'low', resume: false, permission: 'allow-all' },
    { folder: box.folder, model: 'large', resume: false },
  ]);
  expect(starts.map(({ session }) => `${BOX}-${session}`)).toEqual([chosen.session, plain.session]);
});

const here = { repo: { box: BOX, folder: '/' } };

test.each([
  ['an agent that is not here', { agent: 'other' }, 'unsupported'],
  ['a repo by its address', { repo: { remote: 'https://git.invalid/a' } }, 'not_possible'],
  ['an option for a repo', { repo: { remote: '--upload-pack=x/y' } }, 'not_possible'],
  ['a branch without a repo', { branch: 'main' }, 'unsupported'],
  ['a branch in the folder itself', { ...here, branch: 'main' }, 'unsupported'],
  ['a worktree of nothing', { worktree: true }, 'not_possible'],
  ['a manager', { reportsTo: `${BOX}-1` }, 'unsupported'],
  ['a folder that is not there', { repo: { box: BOX, folder: '/not/there' } }, 'not_possible'],
  ['a folder of another box', { repo: { box: OTHER, folder: '/' } }, 'not_possible'],
])('opening with %s is refused', async (_, more, code) => {
  const box = await runningBox(agent);
  const { id } = box.open('hello', more);
  expect(box.result(id)).toEqual({ id, state: 'refused', code });
  expect(box.bodies('session.created')).toEqual([]);
});

test('the same command twice is done once', async () => {
  const box = await runningBox(agent);
  const { id, session } = box.open('hello');
  box.command('session.open', opening, { id });
  const sent = box.send(session, 'more');
  box.command('session.send', { message, mode: 'queue' }, { id: sent, to: session });
  await box.turns(session, 2);
  expect(box.bodies('session.created')).toHaveLength(1);
  expect(box.bodies('command.result')).toHaveLength(2);
  expect(box.bodies('msg.user', session)).toHaveLength(2);
});

test('a command that came too late is refused', async () => {
  const box = await runningBox(agent);
  const id = box.command('session.open', opening, { until: 999 });
  expect(box.result(id)).toMatchObject({ state: 'refused', code: 'expired' });
});

test('what this box cannot do is refused, and never met with silence', async () => {
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  const attached = { text: 'hello', attachments: [{ hash: 'a'.repeat(64), name: 'a', size: 1 }] };
  const asked = [
    box.command('session.open', opening, { needs: ['made-up'] }),
    box.command('session.open', opening, { by: `session:${session}` }),
    box.command('session.open', opening, { name: 'made.up' }),
    box.command('session.open', opening, { args: { agent: 3 } }),
    box.command('session.clear', {}, { to: session }),
    box.command('session.send', { message: attached as never, mode: 'queue' }, { to: session }),
  ];
  expect(asked.map((id) => box.result(id)?.code)).toEqual(asked.map(() => 'unsupported'));
});

test('a command for a session that is deleted or was never here is refused', async () => {
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  box.store.append([{ kind: 'session.deleted', session, body: { deleted: true } }]);
  const asked = [box.send(session, 'more'), box.send(`${BOX}-1`, 'more')];
  expect(asked.map((id) => box.result(id)?.code)).toEqual(['not_possible', 'not_possible']);
  expect(box.bodies('msg.user')).toHaveLength(1);
});

test('a command for another box, or from one that is no member, gets no result', async () => {
  const box = await runningBox(agent, { isFromMember: ({ body }) => body.by !== GONE });
  const asked = [
    box.command('session.open', opening, { to: OTHER }),
    box.command('session.send', { message, mode: 'queue' }, { to: `${OTHER}-1` }),
    box.command('session.open', opening, { by: GONE }),
  ];
  expect(asked.map((id) => box.result(id))).toEqual([undefined, undefined, undefined]);
  expect(box.bodies('session.created')).toEqual([]);
});

test('a session that another box took over is left alone', async () => {
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  box.store.append([
    {
      kind: 'session.owner',
      session,
      term: 2,
      body: { box: OTHER, how: 'taken', position: { log: box.store.log, seq: 1 } },
    },
  ]);
  expect(box.result(box.send(session, 'more'))).toBeUndefined();
  expect(box.bodies('msg.user', session)).toHaveLength(1);
});

test('a command is cancelled if that comes in time', async () => {
  const box = await runningBox(agent);
  const args = { command: 'to-come'.padEnd(36, '0') };
  const early = box.command('cancel', args);
  expect(box.result(early)?.answer).toEqual({ inTime: true });
  box.command('session.open', opening, { id: args.command });
  expect(box.result(args.command)).toMatchObject({ state: 'refused', code: 'cancelled' });
  expect(box.bodies('session.created')).toEqual([]);
  const { id } = box.open('hello');
  const late = box.command('cancel', { command: id });
  expect(box.result(late)?.answer).toEqual({ inTime: false });
});

test('a cancel that comes together with its command wins', async () => {
  const box = await runningBox(agent);
  const id = 'together'.padEnd(36, '0');
  const body = { to: BOX, by: `app:${APP}`, until: 5000 };
  box.store.append([
    { kind: 'command', body: { ...body, id, name: 'session.open', args: opening } },
    { kind: 'command', body: { ...body, id: `${id}1`, name: 'cancel', args: { command: id } } },
  ]);
  box.sessions.look();
  expect(box.result(id)?.code).toBe('cancelled');
  expect(box.bodies('session.created')).toEqual([]);
});

test('no session runs while the network needs what this box cannot do', async () => {
  const box = await runningBox(agent);
  const required = { name: features.requiredSetting('made-up'), value: true };
  box.store.append([{ kind: 'setting', body: required }]);
  const { session } = box.open('hello');
  expect(box.state(session)?.doing).toBe('none');
  expect(box.queue(session)).toHaveLength(1);
});

test('settings decide what was not chosen for a session', async () => {
  const { watched, starts } = watchedAgent(agent);
  const box = await runningBox(watched);
  const set = (name: string, value: unknown): void => {
    box.store.append([{ kind: 'setting', body: { name, value } }]);
  };
  set(settings.writeName({ sort: 'model', of: 'claude' }), 'small');
  set(settings.writeName({ sort: 'effort', of: 'claude' }), 'low');
  set(settings.writeName({ sort: 'compact-at' }), 150_000);
  await box.turns(box.open('hello').session, 1);
  await box.turns(box.open('hello', { model: 'large', effort: 'high' }).session, 1);
  expect(starts).toMatchObject([
    { model: 'small', effort: 'low', compactAt: 150_000 },
    { model: 'large', effort: 'high', compactAt: 150_000 },
  ]);
});

test('a first message that fits in the command and not in the queue is refused', async () => {
  const box = await runningBox(agent);
  const { id } = box.open('a'.repeat(limits.entry - 325), { title: 't' });
  expect(box.result(id)).toEqual({ id, state: 'refused', code: 'not_possible' });
  expect(box.bodies('session.created')).toEqual([]);
});
