import { expect, test } from 'vitest';

import { HandSeam } from '../../test/hand-seam.ts';
import { madeValue } from '../../test/made-value.ts';
import { Connection } from '../connection/connection.ts';
import { deviceLook } from './device-look.ts';
import { followTheme } from './follow-theme.ts';
import { settingChanges } from './setting-changes.ts';

// A device that has kept this, and what its page looks like.
const device = (kept: Record<string, string> = {}) => {
  const store = new Map(Object.entries(kept));
  const styles = new Map<string, string>();
  const dataset: DOMStringMap = {};
  const look = deviceLook.start({
    localStorage: {
      getItem: (name: string) => store.get(name) ?? null,
      setItem: (name: string, text: string) => store.set(name, text),
    } as unknown as Storage,
    document: {
      documentElement: {
        dataset,
        style: {
          setProperty: (name: string, value: string) => styles.set(name, value),
          removeProperty: (name: string) => styles.delete(name),
        } as unknown as CSSStyleDeclaration,
      },
    },
  });
  return { look, dataset, styles, store };
};

test('the page looks as it did on this device before a box is reached', () => {
  const { dataset, styles } = device({ 'flux.theme': 'dark', 'flux.text-size': '18' });
  expect(dataset['theme']).toBe('dark');
  expect(styles.get('--fs')).toBe('1.125rem');
  const plain = device({ 'flux.theme': 'pink', 'flux.text-size': '900' });
  expect(plain.dataset['theme']).toBe('system');
  expect(plain.styles.size).toBe(0);
});

test('the text goes no smaller and no larger than it can be read, and is kept', () => {
  const { look, styles, store } = device();
  look.setSize(99);
  expect(look.size.now()).toBe(19);
  look.setSize(12);
  expect([styles.get('--fs'), store.get('flux.text-size')]).toEqual(['0.8125rem', '13']);
  look.setSize(15);
  expect(styles.size).toBe(0);
});

test('light or dark follows the setting, once a box has said it', () => {
  const { look, dataset, store } = device({ 'flux.theme': 'dark' });
  const seam = new HandSeam();
  seam.leaves = 'values.list';
  const connection = new Connection(seam, { version: '3.0.0' });
  const changes = settingChanges(connection);
  followTheme(connection, changes, look);
  seam.line.hello();
  expect(dataset['theme']).toBe('dark');
  seam.line.answer(seam.line.last('values.list'), { entries: [], boxes: [] });
  expect(dataset['theme']).toBe('system');
  // Of another device.
  seam.line.entries(madeValue(3, 'setting', { name: 'theme', value: { mode: 'light' } }));
  expect([dataset['theme'], store.get('flux.theme')]).toEqual(['light', 'light']);
  // Of this one, before it is saved.
  changes.change('theme', { mode: 'dark' });
  expect(dataset['theme']).toBe('dark');
});
