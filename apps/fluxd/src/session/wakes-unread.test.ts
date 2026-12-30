import { expect, test } from 'vitest';

import type { Script, Step } from '../agent/script.ts';
import { type GivingWorld, givingWorld, minute, second } from '../../test/giving-world.ts';

// A wake that comes back. If its agent has not read it, it is out of the queue, and its reports wait again
// (6-director, 3.3). They come with the next one, worked out anew.

const stands = ({ wakes }: GivingWorld): unknown[] =>
  wakes().map(({ status, reports }) => [status, (reports ?? []).map(({ id }) => id)]);

// These steps in the first turn, and nothing in those after it.
const onlyOnce = (steps: readonly Step[]): Script => {
  const left = [steps];
  return () => left.shift() ?? [];
};

// The first agent does not start before this is over.
const heldFirst =
  (until: Promise<void>) =>
  (attempt: number): Promise<void> =>
    attempt === 1 ? until : Promise.resolve();

test('stopped before its agent had it: nothing more until somebody writes, then all of it', async () => {
  const may = Promise.withResolvers<void>();
  const world = await givingWorld({ starting: () => may.promise });
  const { box, lead, read, report, pass, woken } = world;
  report('one');
  pass(5 * second);
  const turn = await box().running(lead);
  box().command('session.stop', { turn }, { to: lead });
  may.resolve();
  await box().turns(lead, 1);
  expect(stands(world)).toEqual([['removed', ['one']]]);
  expect(box().queue(lead)).toEqual([]);
  report('two');
  pass(10 * minute);
  expect(stands(world)).toHaveLength(1);
  box().send(lead, 'hello');
  await woken(1);
  expect(stands(world)).toEqual([
    ['removed', ['one']],
    ['given', ['one', 'two']],
  ]);
  expect(read).toEqual([
    expect.stringMatching(/2 reports wait[^]*hello$/u),
    expect.stringContaining('says two'),
  ]);
});

test('its agent does not start: tried again after two minutes each, and three times in all', async () => {
  const world = await givingWorld({
    starting: () => Promise.reject(new Error('It does not start.')),
  });
  const { box, lead, report, pass, wakes } = world;
  report('one');
  pass(5 * second);
  await box().turns(lead, 1);
  expect(box().state(lead)).toMatchObject({ run: 'needs_you', why: 'failed' });
  expect(wakes()).toMatchObject([
    { status: 'removed', turn: box().state(lead)?.turn?.id, message: null },
  ]);
  pass(119 * second);
  expect(wakes()).toHaveLength(1);
  pass(second);
  await box().turns(lead, 2);
  pass(2 * minute);
  await box().turns(lead, 3);
  pass(60 * minute);
  expect(stands(world)).toEqual(Array.from({ length: 3 }, () => ['removed', ['one']]));
});

test('its agent went before it had read it: once more at once, and then somebody has to look', async () => {
  const world = await givingWorld({ script: () => [{ do: 'crash', unsaved: true }] });
  const { box, lead, report, pass } = world;
  report('one');
  pass(5 * second);
  await box().turns(lead, 2);
  expect(stands(world)).toEqual([
    ['removed', ['one']],
    ['removed', ['one']],
  ]);
  expect(box().state(lead)).toMatchObject({ run: 'needs_you', why: 'cut' });
  pass(60 * minute);
  expect(stands(world)).toHaveLength(2);
});

test('its agent went after it had read it: given, and it is told to carry on', async () => {
  const world = await givingWorld({
    script: onlyOnce([{ do: 'say', text: 'I look.' }, { do: 'crash' }]),
  });
  const { box, lead, read, report, pass } = world;
  report('one');
  pass(5 * second);
  await box().turns(lead, 2);
  expect(stands(world)).toEqual([['given', ['one']]]);
  expect(read[1]).toContain('This is from Flux.');
  pass(60 * minute);
  expect(stands(world)).toHaveLength(1);
});

test('fluxd ends before its agent had it: it is given by the next one', async () => {
  const may = Promise.withResolvers<void>();
  const world = await givingWorld({
    starting: heldFirst(may.promise),
  });
  const { box, lead, read, report, pass, woken, again } = world;
  report('one');
  pass(5 * second);
  await box().running(lead);
  const ending = again();
  may.resolve();
  await ending;
  await box().turns(lead, 1);
  pass(minute);
  await woken(1);
  expect(stands(world)).toEqual([
    ['removed', ['one']],
    ['given', ['one']],
  ]);
  expect(read).toHaveLength(1);
});

test('an order that comes back names nothing any more, and takes along what waits then', async () => {
  const may = Promise.withResolvers<void>();
  const { box, boss, lead, read, report } = await givingWorld({
    starting: () => may.promise,
  });
  report('one');
  const order = { message: { text: 'Go on.' }, mode: 'queue' } as const;
  const id = box().command('session.send', order, { to: lead, by: `session:${boss}`, term: 1 });
  const turn = await box().running(lead);
  box().command('session.stop', { turn }, { to: lead });
  may.resolve();
  await box().turns(lead, 1);
  expect(box().queue(lead)).toMatchObject([{ id, status: 'held', reports: null, orders: null }]);
  report('two');
  box().command('session.continue', {}, { to: lead });
  await box().turns(lead, 2);
  expect(read).toEqual([expect.stringMatching(/says one[^]*says two[^]*Go on\.$/u)]);
});
