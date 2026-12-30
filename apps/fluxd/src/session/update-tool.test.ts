import { afterEach, expect, test, vi } from 'vitest';

import { drafts } from '../../test/drafts.ts';
import { failingLog } from '../../test/failing-log.ts';
import type { Role } from '../../test/open-world.ts';
import { orderWorld } from '../../test/order-world.ts';

afterEach(() => {
  vi.useRealTimers();
});

const refused = (text: string): object => ({
  failed: true,
  text: expect.stringContaining(`Nothing was changed. ${text}`) as unknown,
});

test('a title is given, and it is a command of the manager', async () => {
  const { box, manager, update, under, team } = await orderWorld();
  const web = under('web');
  expect(await update({ session: web, title: 'The new\nweb', stop: false, close: null })).toEqual({
    failed: false,
    text: `"web", id ${web}: Its title is now "The new".`,
  });
  expect(team.row(web).title).toBe('The new');
  expect(box.bodies('command').at(-1)).toMatchObject({
    to: web,
    name: 'session.update',
    args: { title: 'The new' },
    by: `session:${manager}`,
    until: 1000 + 10 * 60_000,
  });
});

test('one is closed and brought back, and both can come with a title', async () => {
  const { box, manager, update, under, team, send } = await orderWorld();
  const web = under('web');
  const closed = await update({ session: web, title: 'Done', close: true });
  expect(closed).toEqual({
    failed: false,
    text: `"web", id ${web}: Its title is now "Done". It is closed, and what it had left running was ended.`,
  });
  expect(team.row(web)).toMatchObject({
    title: 'Done',
    place: { place: 'settled', at: 1000, by: manager },
  });
  expect((await update({ session: web, close: true })).text).toMatch(/: It was closed already\.$/u);
  expect((await send({ to: web, message: 'Do this.' })).text).toContain(
    'Bring it back with flux_update',
  );
  expect((await update({ session: web, open: true })).text).toMatch(
    /: It is open again\. It does nothing until it gets an order: give it one with flux_send\.$/u,
  );
  expect(team.row(web).place).toMatchObject({ place: 'normal', by: manager });
  expect(box.bodies('msg.user', web)).toEqual([]);
  expect((await update({ session: web, open: true })).text).toMatch(/: It was open already\.$/u);
});

test('the answer says if it was the operator who closed it', async () => {
  const { update, under, team } = await orderWorld();
  const web = under('web');
  team.settle(web);
  expect((await update({ session: web, close: true })).text).toMatch(
    /: It was closed already by the operator\.$/u,
  );
  expect((await update({ session: web, open: true })).text).toContain(
    'It is open again, and does nothing by itself. The operator had closed it, so give it an order only if they asked for that.',
  );
});

test('nothing invites a manager to start one again that the operator stopped', async () => {
  const { box, manager, update, busy } = await orderWorld();
  const web = await busy('web');
  box.command('session.stop', { turn: await box.running(web) }, { to: web });
  await box.turns(web, 1);
  const from = `session:${manager}`;
  box.store.append([drafts.queued(web, 'a', { from, status: 'held' })]);
  expect((await update({ session: web, close: true })).text).toMatch(
    /Of its managers: a\. Withdraw them with flux_send\.$/u,
  );
  box.store.append([drafts.queued(web, 'a', { from, status: 'removed' })]);
  expect(await update({ session: web, close: true })).toMatchObject({ failed: false });
  expect((await update({ session: web, open: true })).text).toMatch(
    /The operator had stopped it, so give it an order only if they asked for that\.$/u,
  );
});

test.each([
  ['nothing', {}, 'Say what to do with it'],
  ['only what is false', { stop: false, close: false, open: false }, 'Say what to do with it'],
  ['to close and to open', { close: true, open: true }, 'It cannot be closed and opened'],
  ['a title of nothing', { title: ' ' }, '"title" could not be read'],
  ['in words', { close: 'yes' }, '"stop", "close" and "open" are true'],
  ['another box', { box: 'mine', close: true }, 'It has no such field'],
])('one that asks for %s is refused in words', async (_, input, text) => {
  const { update, under, orders } = await orderWorld();
  expect(await update({ session: under('web'), ...input })).toMatchObject(refused(text));
  expect(orders()).toEqual([]);
});

test('its own session, one of nobody and one of another team are refused alike', async () => {
  const { update, under, team, manager, orders } = await orderWorld();
  const [plain, gone] = [team.add('plain'), under('gone')];
  const theirs = team.add('theirs', team.add('other', 'director'));
  team.erase(gone);
  const none = 'No session of your team has that id.';
  expect(await update({ close: true })).toMatchObject(refused('Say in "session" which one'));
  expect(await update({ session: manager, close: true })).toMatchObject(
    refused('That is your own'),
  );
  expect(await update({ session: plain, close: true })).toMatchObject(refused(none));
  expect(await update({ session: theirs, close: true })).toMatchObject(refused(none));
  expect(await update({ session: 'nobody', close: true })).toMatchObject(refused(none));
  expect(await update({ session: gone, open: true })).toMatchObject(refused('It was deleted'));
  expect(orders()).toEqual([]);
});

test.each<Role>(['builder', 'ordinary'])('one that is %s changes no session', async (role) => {
  const { update, under, orders } = await orderWorld(role);
  const answer = await update({ session: under('web'), close: true });
  expect(answer).toMatchObject(refused('Only the Director and its Leads'));
  expect(orders()).toEqual([]);
});

test('a subagent changes no session', async () => {
  const { update, under, orders } = await orderWorld();
  const answer = await update({ session: under('web'), close: true }, 'a', true);
  expect(answer).toMatchObject(refused('Only the main agent'));
  expect(orders()).toEqual([]);
});

test('the Director changes its Leads and their Builders, but closes no Lead with open ones', async () => {
  const { update, under, team } = await orderWorld('director');
  const lead = under('lead');
  const web = under('web', lead);
  expect(await update({ session: lead, title: 'x', close: true })).toMatchObject(
    refused(`It still has open Builders: "web", id ${web}. Close them first.`),
  );
  expect(team.row(lead).title).toBe('lead');
  expect(await update({ session: web, close: true })).toMatchObject({ failed: false });
  expect(await update({ session: lead, close: true })).toMatchObject({ failed: false });
  expect(await update({ session: web, open: true })).toMatchObject(
    refused('The Lead that it reports to is settled or deleted.'),
  );
});

test('one that messages wait for is not closed, and the answer says whose they are', async () => {
  const { box, update, under, manager, team } = await orderWorld();
  const web = under('web');
  const ours = { from: `session:${manager}`, status: 'held' };
  box.store.append([
    drafts.queued(web, 'a', ours),
    drafts.queued(web, 'b', { status: 'held' }),
    drafts.queued(web, 'c', ours),
  ]);
  expect(await update({ session: web, title: 'x', close: true })).toMatchObject(
    refused(
      'Messages wait for it. Of its managers: a, c. Withdraw them with flux_send, or let it work on them first. Of the operator or of Flux: 1. You cannot withdraw these, so leave it open.',
    ),
  );
  expect(team.row(web)).toMatchObject({ title: 'web' });
  const api = under('api');
  box.store.append([drafts.queued(api, 'd', { status: 'held' })]);
  expect((await update({ session: api, close: true })).text).not.toContain('managers');
  const last = under('last');
  box.store.append([drafts.queued(last, 'e', ours)]);
  expect((await update({ session: last, close: true })).text).toMatch(/work on them first\.$/u);
});

test.each([
  ['question', 'It asks something. Answer it with flux_send'],
  ['sign_in', 'Only the operator can put that right, so tell the operator.'],
  ['context_full', 'It needs somebody, as its context is full. Give it an order with flux_send'],
])('one that needs somebody for %s is not closed', async (why, text) => {
  const { box, update, under } = await orderWorld();
  const web = under('web');
  const body = { run: 'needs_you', why, doing: 'none' };
  box.store.append([{ kind: 'session.state', session: web, term: 1, body }]);
  const { failed, text: said } = await update({ session: web, close: true });
  expect(failed).toBe(true);
  expect(said).toContain(text);
});

test.each([
  ['failed', 'Its last turn failed'],
  ['cut', 'Its last turn was cut off'],
])('one whose last turn is %s can be closed, and the answer says so', async (why, text) => {
  const { box, update, under, team } = await orderWorld();
  const web = under('web');
  const body = { run: 'needs_you', why, doing: 'none', since: 1000 };
  box.store.append([{ kind: 'session.state', session: web, term: 1, body }]);
  const answer = await update({ session: web, close: true });
  expect(answer.failed).toBe(false);
  expect(answer.text).toContain(`${text}, so its work may not be whole: look with flux_read.`);
  expect(team.row(web).place?.place).toBe('settled');
  expect((await update({ session: web, close: true })).text).toMatch(/: It was closed already\.$/u);
});

test('one that failed so often that the operator was asked is not closed, until it is another failure', async () => {
  const { box, update, under, orders } = await orderWorld();
  const web = under('web');
  const body = { run: 'needs_you', why: 'failed', doing: 'none' };
  const report = (id: string, code?: string): void => {
    const said = { id, kind: 'stopped', needs: 'operator', status: 'It failed.', code };
    box.store.append([{ kind: 'report', session: web, term: 1, body: said }]);
  };
  box.store.append([{ kind: 'session.state', session: web, term: 1, body }]);
  report('a', 'failed_again');
  report('b');
  expect(await update({ session: web, close: true })).toMatchObject(
    refused('It failed several times in a row, and the operator was asked to look there.'),
  );
  expect(orders()).toEqual([]);
  report('c', 'failed');
  expect(await update({ session: web, close: true })).toMatchObject({ failed: false });
});

test.each([
  ['no_account', 'It waits for an account, and goes on by itself once it has one.'],
  ['service', 'The service could not be reached for it'],
])('one that waits for %s is not closed, whatever waits in it', async (why, text) => {
  const { box, update, under } = await orderWorld();
  const web = under('web');
  const body = { run: 'waiting_for_account', why, doing: 'none' };
  box.store.append([
    { kind: 'session.state', session: web, term: 1, body },
    drafts.queued(web, 'a'),
  ]);
  expect(await update({ session: web, close: true })).toMatchObject(refused(text));
});

test('one that comes back counts against the limit, also if two are asked for at once', async () => {
  const { box, update, under, team } = await orderWorld();
  const [web, api, more] = [under('web'), under('api'), under('more')];
  for (const one of [web, api]) team.settle(one);
  box.store.append([{ kind: 'setting', body: { name: 'team-limit', value: 2 } }]);
  const came = await Promise.all([
    update({ session: web, open: true }, 'a'),
    update({ session: api, open: true }, 'b'),
  ]);
  expect(came.map(({ failed }) => failed)).toEqual([false, true]);
  expect(came[1]?.text).toBe(
    'Nothing was changed. Open there: 2 of at most 2. Close one that is done first, or ask the operator.',
  );
  expect(await update({ session: api, title: 'x', open: true })).toMatchObject(
    refused('Open there'),
  );
  expect(team.row(api).title).toBe('api');
  expect(await update({ session: more, close: true })).toMatchObject({ failed: false });
  expect(await update({ session: api, open: true })).toMatchObject({ failed: false });
});

test('what cannot be written down now is done later, and is not to be asked for again', async () => {
  const around = failingLog.without(
    (all) => JSON.stringify(all).includes('"title","value":"x"'),
    new TypeError('not now'),
  );
  const { update, under } = await orderWorld('lead', { around });
  const web = under('web');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const updating = update({ session: web, title: 'x' });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await updating).toEqual({
    failed: false,
    text: `"web", id ${web}: It is asked for, and this box does it as soon as it can. Do not ask for it again.`,
  });
});
