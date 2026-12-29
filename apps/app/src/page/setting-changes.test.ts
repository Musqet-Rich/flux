import type { Requests } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { HandSeam } from '../../test/hand-seam.ts';
import { madeValue } from '../../test/made-value.ts';
import { Connection } from '../connection/connection.ts';
import type { Value } from '../connection/value-list.ts';
import type { SettingChanges } from './setting-changes.ts';
import { settingChanges } from './setting-changes.ts';
import type { SettingInSight } from './setting-in-sight.ts';
import { settingInSight } from './setting-in-sight.ts';

const days = (seq: number, value: unknown): string =>
  madeValue(seq, 'setting', { name: 'settle-after', value });

interface World extends SettingChanges {
  seam: HandSeam;
  inSight: () => SettingInSight<'settle-after'>;
  // What was asked for, the newest last.
  asked: () => unknown[];
  settled: () => Promise<void>;
  values: () => readonly Value[];
}

const start = (...entries: string[]): World => {
  const seam = new HandSeam();
  seam.leaves = 'values.list';
  const connection = new Connection(seam, { version: '3.0.0' });
  const changes = settingChanges(connection);
  seam.line.hello();
  seam.line.answer(seam.line.last('values.list'), { entries, boxes: [] });
  return {
    ...changes,
    seam,
    values: () => connection.values.now().values,
    inSight: () => settingInSight(connection.values.now(), changes.standing.now(), 'settle-after'),
    asked: () =>
      seam.line.asked('value.set').map(({ params }) => {
        const { stamp, body } = params as Requests['value.set']['params'];
        return [stamp, body['value']];
      }),
    settled: async () => {
      await vi.waitFor(() => {
        expect(changes.standing.now().get('settle-after')?.is).not.toBe('sent');
      });
    },
  };
};

test('a change is in sight at once, and saved over the value that was seen', async () => {
  const { seam, change, inSight, asked, settled } = start(days(4, 7));
  expect(inSight()).toEqual({ value: 7, isKnown: true, change: undefined });
  change('settle-after', 'off');
  expect(inSight()).toMatchObject({ value: 'off', change: { is: 'sent' } });
  expect(asked()).toEqual([[4, 'off']]);
  seam.line.answer(seam.line.last('value.set'), { stamp: 5 });
  await settled();
  // The new value itself may come later than the answer.
  expect(inSight()).toMatchObject({ value: 'off', change: { is: 'saved' } });
  change('settle-after', 1);
  expect(asked().at(-1)).toEqual([5, 1]);
});

test('of two changes in a row the later one is saved, over the first', async () => {
  const { seam, change, inSight, asked, settled } = start();
  change('settle-after', 1);
  change('settle-after', 7);
  expect(asked()).toEqual([[null, 1]]);
  seam.line.answer(seam.line.last('value.set'), { stamp: 5 });
  await vi.waitFor(() => {
    expect(asked().at(-1)).toEqual([5, 7]);
  });
  expect(inSight()).toMatchObject({ value: 7, change: { is: 'sent' } });
  seam.line.answer(seam.line.last('value.set'), { stamp: 6 });
  await settled();
  expect(inSight()).toMatchObject({ value: 7, change: { is: 'saved' } });
});

test('one that is refused goes back to what is in force, and says why', async () => {
  const { seam, change, inSight, settled } = start(days(4, 7));
  change('settle-after', 1);
  seam.line.entries(days(9, 12));
  seam.line.refuse(seam.line.last('value.set'), 'newer');
  await settled();
  expect(inSight()).toEqual({ value: 12, isKnown: true, change: { is: 'failed', code: 'newer' } });
});

test('what someone else changes later is shown, and is not called saved', async () => {
  const { seam, change, inSight, settled } = start();
  change('settle-after', 1);
  seam.line.answer(seam.line.last('value.set'), { stamp: 5 });
  await settled();
  seam.line.entries(days(9, 'off'));
  expect(inSight()).toEqual({ value: 'off', isKnown: true, change: undefined });
});

test('going back to a default writes null, and not the default itself', async () => {
  const { seam, change, inSight, asked, settled } = start(days(4, 7));
  change('settle-after', 3);
  expect(asked()).toEqual([[4, null]]);
  expect(inSight()).toMatchObject({ value: 3, change: { is: 'sent' } });
  seam.line.answer(seam.line.last('value.set'), { stamp: 5 });
  await settled();
  expect(inSight()).toMatchObject({ value: 3, change: { is: 'saved' } });
  // Each field of its own.
  change('theme', { mode: 'system', colours: { light: {}, dark: {} } });
  expect(asked().at(-1)).toEqual([null, { mode: null, colours: { light: {}, dark: {} } }]);
});

test('a default for an agent keeps its name, also in the change that waited', async () => {
  const { seam, change } = start();
  change('model', 'middle', 'claude');
  change('model', null, 'claude');
  const body = { name: 'model/claude', value: 'middle' };
  expect(seam.line.last('value.set').params).toMatchObject({ body });
  seam.line.answer(seam.line.last('value.set'), { stamp: 5 });
  await vi.waitFor(() => {
    expect(seam.line.last('value.set').params).toMatchObject({
      body: { name: 'model/claude', value: null },
      stamp: 5,
    });
  });
});

test('a value that comes by before the first answer does not make the others known', () => {
  const values = start(days(4, 7)).values();
  expect(values).toHaveLength(1);
  const early = { state: 'loading', values } as const;
  expect(settingInSight(early, new Map(), 'keep-details').isKnown).toBe(false);
  const refused = { state: 'failed', values } as const;
  expect(settingInSight(refused, new Map(), 'settle-after').isKnown).toBe(true);
});

test('a value of a later version is shown as the default, and the default is not known at first', () => {
  expect(start(days(4, 'at noon')).inSight().value).toBe(3);
  const loading = { state: 'loading', values: [] } as const;
  expect(settingInSight(loading, new Map(), 'settle-after').isKnown).toBe(false);
});
