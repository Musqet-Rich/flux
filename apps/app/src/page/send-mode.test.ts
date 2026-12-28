import type { SettingValues } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { HandSeam } from '../../test/hand-seam.ts';
import { madeValue } from '../../test/made-value.ts';
import { Connection } from '../connection/connection.ts';
import { keptText } from './kept-text.ts';
import { sendMode } from './send-mode.ts';

const start = (
  kept: string | null,
): { seam: HandSeam; now: () => SettingValues['send']; set: (text: string) => void } => {
  const seam = new HandSeam();
  seam.leaves = 'values.list';
  const set = vi.fn<(text: string) => void>();
  const mode = sendMode(new Connection(seam, { version: '3.0.0' }).values, {
    now: () => kept,
    set,
  });
  seam.line.hello();
  return { seam, now: mode.now, set };
};

const say = ({ line }: HandSeam, entries: string[]): void => {
  line.answer(line.last('values.list'), { entries, boxes: [] });
};
const queue = madeValue(1, 'setting', { name: 'send', value: 'queue' });

test('does what this device last knew until the settings are there', () => {
  const { seam, now, set } = start('queue');
  expect(now()).toBe('queue');
  say(seam, []);
  expect(now()).toBe('steer');
  expect(set).toHaveBeenCalledWith('steer');
});

test('does the default if this device knows none, or one that makes no sense', () => {
  expect(start(null).now()).toBe('steer');
  expect(start('later').now()).toBe('steer');
});

test('keeps the setting, and goes on with it after a break', () => {
  const { seam, now, set } = start(null);
  say(seam, [queue]);
  expect(now()).toBe('queue');
  expect(set).toHaveBeenCalledWith('queue');
  seam.line.events.closed();
  expect(now()).toBe('queue');
});

test('a browser that keeps nothing is no fault', () => {
  const page = {
    get localStorage(): Storage {
      throw new TypeError('not allowed');
    },
  };
  const none = keptText(page, 'x');
  expect(() => {
    none.set('queue');
  }).not.toThrow();
  expect(none.now()).toBeNull();
});
