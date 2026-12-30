import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { drafts } from '../../test/drafts.ts';
import { readWorld } from '../../test/read-world.ts';

test('a Lead sees its open Builders, each with its last report whole', async () => {
  const { box, add, read, report, manager, state } = await readWorld();
  const [web, api] = [add('web', manager), add('api', manager)];
  const status = `Begin\n${'x'.repeat(3980)}\nend`;
  state(web, {
    run: 'needs_you',
    why: 'failed',
    since: 1000,
    context: 123_456,
    repo: { remote: 'example.com/team/web' },
    branch: 'fix-it',
  });
  report(web, 'r-old');
  report(web, 'r-new', { kind: 'blocked', needs: 'manager', status, next: 'I wait.' });
  box.store.append([
    { kind: 'account', body: { id: 'one', name: 'The first', type: 'subscription' } },
    { kind: 'account.using', body: { account: 'one' } },
    { kind: 'box.info', body: { name: 'mill', version: '3.0.0', features: [] } },
  ]);
  const { text, failed } = await read();
  expect(failed).toBe(false);
  expect(text).toContain(`Builder "web", id ${web}
State: needs somebody, as its last turn failed. Since: just now.
Repo: "example.com/team/web", branch "fix-it". Context: 123,456 tokens. Account: "The first".
Report r-old, just now, new to you: done, needs nobody.
> I am done with r-old.
Report r-new, just now, new to you: blocked, needs its manager.
> Begin
> ${'x'.repeat(3980)}
> end
Next:
> I wait.`);
  expect(text).toContain(`Builder "api", id ${api}
State: not begun yet.
Repo: none. Context: not known. Account: "The first".`);
  expect(text).toContain(
    'Reports that are new to you: 2, of which 2 are shown. Those count as given',
  );
  expect(text).toContain('Settled, and not listed: 0.');
  expect(text).toMatch(
    /\nBox "mill", this one: awake\. Load \d+\.\d on \d+ cores\. Account in use: "The first"\.$/u,
  );
});

test('the Director sees its Leads, and under each a line for every open Builder', async () => {
  const { add, read, settle, manager, asked } = await readWorld('director');
  const [one, two] = [add('one', 'director'), add('two', 'director')];
  const builder = add('below', one);
  settle(add('done below', one));
  asked(builder, 'session.stop', { args: { turn: 't' } });
  settle(add('gone', 'director'));
  add('nobody asked me');
  const { text } = await read();
  const at = [
    `Lead "one", id ${one}`,
    `- Builder "below", id ${builder}: not begun yet. Stopped by the operator just now: leave it`,
    `Lead "two", id ${two}`,
  ].map((part) => text.indexOf(part));
  expect(at.every((place) => place > 0)).toBe(true);
  expect(at).toEqual(at.toSorted((a, b) => a - b));
  for (const other of ['done below', 'gone', 'nobody asked me', manager]) {
    expect(text).not.toContain(other);
  }
  expect(text).toContain('Settled, and not listed: 1.');
});

test('the Director is told of open Builders that no open Lead has, and a Lead is not', async () => {
  const { add, read, settle, erase } = await readWorld('director');
  const [one, two, three] = [
    add('one', 'director'),
    add('two', 'director'),
    add('three', 'director'),
  ];
  const [below, left] = [add('below one', one), add('below two', two)];
  add('below three', three);
  settle(add('done below one', one));
  expect((await read()).text).not.toContain('whose Lead is');
  settle(one);
  erase(two);
  expect((await read()).text).toContain(
    `\nOpen Builders whose Lead is settled or deleted: "below one", id ${below}; "below two", id ${left}.\n`,
  );
  const lead = await readWorld();
  const other = lead.add('other', 'director');
  lead.add('not of its team', other);
  lead.settle(other);
  expect((await lead.read()).text).not.toContain('whose Lead is');
});

// So many names, of letters alone.
const names = (count: number): string[] =>
  Array.from({ length: count }, (_, at) =>
    [676, 26, 1]
      .map((by) => String.fromCodePoint(97 + (Math.floor(at / by) % 26)))
      .join('')
      .padEnd(30, 'x'),
  );

test('a long title is cut, and shown as such', async () => {
  const { box, add, read, manager } = await readWorld();
  box.store.append([drafts.titled(add('web', manager), 't'.repeat(200))]);
  expect((await read()).text).toContain(`Builder "${'t'.repeat(120)}…", id`);
});

test('a team that is too large for one answer has the rest of it counted', async () => {
  const { add, addAll, read } = await readWorld('director');
  const lead = add('one', 'director');
  addAll(names(200), lead);
  const builders = (await read()).text;
  expect(builders).not.toContain('lack of room');
  addAll(names(400).slice(200), lead);
  const first = (await read()).text;
  expect(first.length).toBeLessThanOrEqual(40_000);
  expect(first).toMatch(/Not shown for lack of room: 0 reports, \d+ Builders\./u);
});

test('so has one with more Leads than that', async () => {
  const { addAll, read } = await readWorld('director');
  addAll(names(200), 'director');
  const { text } = await read();
  expect(text.length).toBeLessThanOrEqual(40_000);
  expect(text).toMatch(/Not shown for lack of room: \d+ more sessions of your team\./u);
});

test('what waits for a session and what it left running is told', async () => {
  const { box, add, read, state, manager } = await readWorld();
  const web = add('web', manager);
  state(web, {
    turn: { id: 'a-turn', openedBy: 'message', how: 'finished', ended: 1 },
    background: [{ id: 'b', title: 'a server' }],
    repo: { box: BOX, folder: '/a' },
  });
  box.store.append([drafts.queued(web, 'm')]);
  const { text } = await read();
  expect(text).toContain(
    'State: its turn is over. Messages that wait for it: 1. Still running in the background: 1.',
  );
  expect(text).toContain('Repo: "/a". Context');
});

test('a question that it ended with is shown', async () => {
  const { box, add, read, state, manager } = await readWorld();
  const web = add('web', manager);
  box.store.append([drafts.say(web, 'Done. Shall I merge it?')]);
  state(web, { run: 'needs_you', why: 'question' });
  expect((await read()).text).toContain('It asks:\n> Shall I merge it?');
});

test('one that Flux wrote says so, and one named "up to and including" deals with those before', async () => {
  const { box, add, read, report, manager } = await readWorld();
  const web = add('web', manager);
  for (const id of ['r1', 'r2']) report(web, id);
  const wake = { id: 'w', from: 'flux', what: 'wake', mode: 'queue', status: 'given' } as const;
  const reports = [{ id: 'r2', upTo: true }, { id: 'r2' }];
  box.store.append([{ kind: 'queue', session: manager, term: 1, body: { ...wake, reports } }]);
  // One that came back unread gave nothing.
  const back = { ...wake, id: 'w2', status: 'removed', reports: [{ id: 'r3' }] } as const;
  box.store.append([{ kind: 'queue', session: manager, term: 1, body: back }]);
  report(web, 'r3', { kind: 'stopped', code: 'no_report' });
  const { text } = await read();
  expect(text).toContain('Report r3, written by Flux in its place, just now, new to you: stopped');
  expect(text).toContain('Reports that are new to you: 1, of which 1 are shown.');
});

test('a team of nobody is said to be empty', async () => {
  const { read } = await readWorld();
  expect((await read()).text).toMatch(
    /\n\nNo session of your team is open\.\n\nReports that are new to you: 0/u,
  );
});

test('eight that report as much as they may are shown whole, and within the limit', async () => {
  const { add, read, report, manager } = await readWorld();
  const all = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((name) => ({
    name,
    session: add(name, manager),
  }));
  for (const { name, session } of all) report(session, `r-${name}`, { status: name.repeat(4000) });
  const { text } = await read();
  for (const { name } of all) expect(text).toContain(`> ${name.repeat(4000)}\n`);
  expect(text.length).toBeLessThanOrEqual(40_000);
  expect(text).not.toContain('lack of room');
});

test('settled ones are not listed, but those with reports that are new are named, and can be read', async () => {
  const { add, read, report, settle, manager } = await readWorld();
  const [web, api] = [add('web', manager), add('api', manager)];
  report(web, 'r1');
  settle(web);
  settle(api);
  const { text } = await read();
  expect(text).toContain(
    `Settled, and not listed: 2. Of these, some have reports that are new to you: "web", id ${web} (1).`,
  );
  const one = await read({ session: web });
  expect(one.text).toContain(`Builder "web", id ${web}, settled\n`);
  expect(one.text).toContain('Settled by the operator: leave it unless they ask.');
  expect(one.text).toContain('Report r1, just now, new to you');
});

test('of many settled ones only some are named, and the others are counted', async () => {
  const { add, read, report, settle, manager } = await readWorld();
  for (const name of 'abcdefghijkl') {
    const session = add(name, manager);
    report(session, `r-${name}`);
    settle(session);
  }
  const { text } = await read();
  expect(text.match(/\(1\)/gu)).toHaveLength(10);
  expect(text).toContain('; and 2 more.');
});
