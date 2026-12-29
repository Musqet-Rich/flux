import type { Requests } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { HandSeam } from '../../test/hand-seam.ts';
import { madeValue } from '../../test/made-value.ts';
import { Connection } from '../connection/connection.ts';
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

test('a value of a later version is shown as the default, and the default is not known at first', () => {
  expect(start(days(4, 'at noon')).inSight().value).toBe(3);
  const loading = { state: 'loading', values: [] } as const;
  expect(settingInSight(loading, new Map(), 'settle-after').isKnown).toBe(false);
});
