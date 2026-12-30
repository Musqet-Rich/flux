import { expect, test } from 'vitest';

import { givingWorld, minute, second } from '../../test/giving-world.ts';

// How a manager is given its wakes (6-director, 3.3).

test('five seconds after a report its Lead is given it, all in one write', async () => {
  const { box, lead, read, report, pass, wakes, woken } = await givingWorld();
  const writes: string[][] = [];
  report('one');
  pass(4 * second);
  expect(wakes()).toEqual([]);
  report('two');
  box().store.watch(({ kinds }) => {
    writes.push([...kinds]);
  });
  pass(second);
  await woken(1);
  const [wake] = wakes();
  expect(wake).toMatchObject({
    from: 'flux',
    mode: 'queue',
    status: 'given',
    reports: [{ id: 'one' }, { id: 'two' }],
    orders: [],
    turn: box().state(lead)?.turn?.id,
  });
  // It never stood in the queue.
  const first = writes.find((kinds) => kinds.includes('queue'));
  expect(first).toEqual(expect.arrayContaining(['queue', 'msg.user', 'session.state']));
  expect(box().bodies('queue', lead)).toHaveLength(1);
  expect(read).toHaveLength(1);
  expect(read[0]).toMatch(/^\[From Flux\]\n\n[^]*says one[^]*says two/u);
  expect(box().bodies('msg.user', lead)).toMatchObject([
    { id: wake?.id, from: 'flux', text: expect.stringContaining('says one') as unknown },
  ]);
});

test('what only informs starts nothing, and comes along with the next', async () => {
  const { report, pass, wakes, woken } = await givingWorld();
  report('at-it', { kind: 'progress' });
  pass(20 * minute);
  expect(wakes()).toEqual([]);
  report('done');
  pass(5 * second);
  await woken(1);
  expect(wakes()[0]?.reports).toEqual([{ id: 'done' }, { id: 'at-it' }]);
});

test('the next one comes two minutes after it, and nothing twice', async () => {
  const { report, pass, wakes, woken } = await givingWorld();
  report('one');
  pass(5 * second);
  await woken(1);
  report('two');
  pass(119 * second);
  expect(wakes()).toHaveLength(1);
  pass(second);
  await woken(2);
  expect(wakes().map(({ reports }) => reports)).toEqual([[{ id: 'one' }], [{ id: 'two' }]]);
});

test('a turn that runs is left alone, and the wake comes after it', async () => {
  const go = Promise.withResolvers<void>();
  const { box, lead, read, report, pass, wakes, woken } = await givingWorld({
    script: () => [{ do: 'wait', until: go.promise }],
  });
  box().send(lead, 'hello');
  await box().running(lead);
  report('one');
  pass(minute);
  expect(wakes()).toEqual([]);
  go.resolve();
  await woken(1);
  expect(read.map((text) => text.includes('says one'))).toEqual([false, true]);
});

test('the operator who writes at that moment goes first, and in a turn without reports', async () => {
  const { box, lead, read, report, pass, wakes, woken } = await givingWorld();
  report('one');
  pass(4 * second);
  box().send(lead, 'hello');
  pass(second);
  await woken(1);
  expect(read[0]).toContain('1 report waits, see `flux_read`.');
  expect(read[0]).not.toContain('says one');
  expect(read[1]).toContain('says one');
  expect(wakes()).toHaveLength(1);
});

test('an order from above takes them along, in front of it, and names them', async () => {
  const { box, boss, lead, read, report, pass, wakes } = await givingWorld();
  report('at-it', { kind: 'progress' });
  report('done');
  const order = { message: { text: 'Go on.' }, mode: 'queue' } as const;
  const id = box().command('session.send', order, { to: lead, by: `session:${boss}`, term: 1 });
  await box().turns(lead, 1);
  expect(read[0]).toMatch(
    /^\[From Flux\]\n\n[^]*says done[^]*says at-it[^]*\n\n\[From the Director, "boss"\]\n\n[^]*Go on\.$/u,
  );
  expect(box().bodies('queue', lead).at(-1)).toMatchObject({
    id,
    status: 'given',
    reports: [{ id: 'done' }, { id: 'at-it' }],
  });
  // The chat has the order as it was written.
  expect(
    box()
      .bodies('msg.user', lead)
      .map(({ text }) => text),
  ).toEqual(['Go on.']);
  pass(3 * minute);
  expect(wakes()).toEqual([]);
});

test('asleep for hours and awake again: one wake for all of it', async () => {
  const { box, report, pass, wakes, woken } = await givingWorld();
  report('one');
  report('two');
  box().sessions.woke();
  box().sessions.look();
  pass(10 * 60 * minute);
  await woken(1);
  pass(second);
  expect(wakes()).toHaveLength(1);
  expect(wakes()[0]?.reports).toHaveLength(2);
});
