import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { readWorld } from '../../test/read-world.ts';

const inTeam = {
  failed: true,
  text: expect.stringContaining('No session of your team') as unknown,
};

test('what does not fit is said, those that need somebody go first, and only what was shown is given', async () => {
  const { add, read, report, manager, finish, goOn, given } = await readWorld();
  const [web, api] = [add('web', manager), add('api', manager)];
  const status = 'x'.repeat(4000);
  for (let at = 0; at < 9; at += 1) report(web, `w-${String(at)}`, { status });
  report(api, 'asks', { kind: 'question', status });
  const first = await read();
  expect(first.text.length).toBeLessThanOrEqual(40_000);
  expect(first.text).toContain('Report asks,');
  expect(first.text).toContain('Not shown for lack of room: 1 reports, 0 Builders.');
  expect(first.text).toContain('Reports that are new to you: 10, of which 9 are shown.');
  expect(first.text).not.toContain('Report w-8,');
  // The rest comes at once, if it is asked for again, and what was shown is not new any more.
  const second = await read();
  expect(second.text).toContain('Report w-8, just now, new to you');
  expect(second.text).toContain('Report asks, just now: question');
  expect(second.text).toContain('Reports that are new to you: 1, of which 1 are shown.');
  expect(given()).toEqual([]);
  await finish();
  expect(given()).toEqual([
    ['w-0', 'w-1', 'w-2', 'w-3', 'w-4', 'w-5', 'w-6', 'w-7', 'asks', 'w-8'],
  ]);
  await goOn();
  expect((await read()).text).toContain('Reports that are new to you: 0, of which 0 are shown.');
  await finish();
  expect(given()).toHaveLength(1);
});

test('reports read in a turn that is stopped or cut off are not given', async () => {
  const { box, add, read, report, manager, finish, goOn, die, given } = await readWorld();
  report(add('web', manager), 'r1');
  await read();
  die();
  await box.turns(manager, 1);
  expect(given()).toEqual([]);
  // Nobody can tell what its agent had read, so it begins anew, and the message itself brings them.
  await goOn();
  expect(box.bodies('queue', manager).at(-1)).toMatchObject({ reports: [{ id: 'r1' }] });
  expect((await read()).text).toContain('Reports that are new to you: 0,');
  await finish();
  expect(box.bodies('turn.ended', manager).map(({ how }) => how)).toEqual(['cut', 'finished']);
  expect(given()).toEqual([]);
});

test('one that a wake named meanwhile is not named again', async () => {
  const { box, add, read, report, manager, finish, given } = await readWorld();
  const web = add('web', manager);
  report(web, 'r1');
  report(web, 'r2');
  await read();
  const wake = { id: 'w', from: 'flux', what: 'wake', mode: 'queue', status: 'given' } as const;
  box.store.append([
    { kind: 'queue', session: manager, term: 1, body: { ...wake, reports: [{ id: 'r1' }] } },
  ]);
  await finish();
  expect(given()).toEqual([['r2']]);
});

test('reports read in a turn that is stopped are not given', async () => {
  const { box, add, read, report, manager, given } = await readWorld(
    'lead',
    {},
    {
      stop: () => Promise.resolve(),
    },
  );
  report(add('web', manager), 'r1');
  await read();
  box.command('session.stop', { turn: await box.running(manager) }, { to: manager });
  await box.turns(manager, 1);
  expect(box.bodies('turn.ended', manager)).toMatchObject([{ how: 'stopped' }]);
  expect(given()).toEqual([]);
});

test('what a subagent reads still waits for the main agent', async () => {
  const { add, read, report, manager, finish, given } = await readWorld();
  report(add('web', manager), 'r1');
  expect((await read({}, true)).text).toContain('They still wait for the main agent');
  await finish();
  expect(given()).toEqual([]);
});

test('no session outside its team is shown, and the refusal does not say whether there is one', async () => {
  const { add, read, erase, manager } = await readWorld();
  const other = add('other', add('other lead', 'director'));
  const gone = add('gone', manager);
  erase(gone);
  const answers = await Promise.all(
    [other, add('alone'), manager, gone, `${BOX}-nothing`, 'x'].map((session) => read({ session })),
  );
  expect(new Set(answers.map(({ text }) => text)).size).toBe(1);
  expect(answers[0]).toEqual(inTeam);
});

test('the Director reads a Builder of its Lead, whose reports are not its own to be given', async () => {
  const { add, read, report, finish, given } = await readWorld('director');
  const builder = add('below', add('one', 'director'));
  report(builder, 'r1');
  report(builder, 'r2');
  const { text } = await read({ session: builder });
  expect(text).toContain('Report r2, just now: done');
  expect(text).not.toContain('Report r1');
  expect(text).not.toContain('new to you');
  await finish();
  expect(given()).toEqual([]);
});

test.each(['builder', 'ordinary'] as const)('a %s session has no team to read', async (role) => {
  const { read } = await readWorld(role);
  expect(await read()).toMatchObject({
    failed: true,
    text: expect.stringContaining('Only the Director') as unknown,
  });
});

test.each([
  { session: 7 },
  { before: `${BOX}.run1:1` },
  { session: 'any', before: 7 },
  { session: 'any', before: 'no place' },
])('%j is refused in words', async (input) => {
  const { read } = await readWorld();
  expect(await read(input)).toMatchObject({
    failed: true,
    text: expect.stringContaining('could not be read') as unknown,
  });
});

test('it writes nothing but what it read, and only at the end of the turn', async () => {
  const { box, add, read, report, manager } = await readWorld();
  const web = add('web', manager);
  report(web, 'r1');
  const before = [box.written(web), box.written(manager)];
  await read();
  await read({ session: web });
  expect([box.written(web), box.written(manager)]).toEqual(before);
});

test('only the agent of a manager is told of it', async () => {
  const [lead, builder] = [await readWorld('lead'), await readWorld('builder')];
  expect(lead.tools()).toContain('flux_read');
  expect(builder.tools()).not.toContain('flux_read');
});

test('what it has read in this turn is not new to it, nor counted of a settled one', async () => {
  const { add, read, report, settle, manager } = await readWorld();
  const [web, api] = [add('web', manager), add('api', manager)];
  report(web, 'r1');
  report(web, 'r2');
  report(api, 'r3');
  settle(web);
  expect((await read()).text).toContain(`new to you: "web", id ${web} (2).`);
  await read({ session: web });
  const again = await read();
  expect(again.text).toContain('Settled, and not listed: 1.\n');
  expect(again.text).toContain('Report r3, just now: done');
  expect(again.text).toContain('Reports that are new to you: 0, of which 0 are shown.');
  report(web, 'r4');
  const last = await read({ session: web });
  expect(last.text).toContain('Report r4, just now, new to you');
  expect(last.text).not.toMatch(/Report r[12],/u);
});
