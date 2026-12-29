import { expect, test, vi } from 'vitest';

import { box, session } from '../../test/hand-line.ts';
import { madeValue } from '../../test/made-value.ts';
import { readEntries } from '../connection/read-entries.ts';
import type { Value } from '../connection/value-list.ts';
import { firstAt } from './first-at.ts';
import { pageVisible } from './page-visible.ts';
import { valuesNow } from './values-now.ts';
import { visiblePart } from './visible-part.ts';

const values = (...all: [string, object][]): Value[] =>
  readEntries(all.map(([kind, body], at) => madeValue(at + 1, kind, body))).map(
    (one) => Object.assign(one, { box }) as Value,
  );

test('finds the first one below a line, and looks at a few only', () => {
  const endOf = vi.fn<(at: number) => number>((at) => (at + 1) * 10);
  expect(firstAt(5000, endOf, 12_345)).toBe(1234);
  expect(endOf.mock.calls.length).toBeLessThan(15);
  expect(firstAt(3, endOf, 0)).toBe(0);
  expect(firstAt(3, endOf, 30)).toBeUndefined();
  expect(firstAt(0, endOf, 0)).toBeUndefined();
});

test('the page takes the room a keyboard leaves, but not while it is zoomed', () => {
  const heard = new Map<string, () => void>();
  const viewport = {
    offsetTop: 0,
    height: 800,
    scale: 1,
    addEventListener: (type: string, tell: () => void) => {
      heard.set(type, tell);
    },
    removeEventListener: vi.fn<() => void>(),
  };
  const part = visiblePart(viewport as never);
  expect(part.now()).toEqual({ top: 0, height: 800 });
  Object.assign(viewport, { offsetTop: 20, height: 450 });
  heard.get('resize')?.();
  const small = part.now();
  expect(small).toEqual({ top: 20, height: 450 });
  heard.get('scroll')?.();
  expect(part.now()).toBe(small);
  viewport.scale = 2;
  heard.get('resize')?.();
  expect(part.now()).toBeNull();
  expect(visiblePart(null).now()).toBeNull();
});

test('knows whether the page is on screen', () => {
  const page = {
    visibilityState: 'visible',
    addEventListener: vi.fn<() => void>(),
    removeEventListener: vi.fn<() => void>(),
  };
  const isVisible = pageVisible(page as never);
  expect(isVisible.now()).toBe(true);
  page.visibilityState = 'hidden';
  expect(isVisible.now()).toBe(false);
  isVisible.watch(vi.fn<() => void>())();
  expect(page.removeEventListener.mock.calls).toEqual(page.addEventListener.mock.calls);
});

test('a setting is as it is in force, or at its default', () => {
  const some = values(
    ['setting', { name: 'send', value: 'queue' }],
    ['setting', { name: 'settle-after', value: 'from later' }],
    ['setting', { name: 'director', value: session }],
    ['box.info', { name: 'harbour', version: '3.0.0', features: [] }],
  );
  expect(some).toHaveLength(4);
  expect(valuesNow.setting(some, 'send')).toBe('queue');
  expect(valuesNow.setting([], 'send')).toBe('steer');
  expect(valuesNow.setting(some, 'settle-after')).toBe(3);
  expect(valuesNow.setting(some, 'director')).toBe(session);
  expect(valuesNow.setting([], 'director')).toBeNull();
  expect(valuesNow.director({ state: 'ready', values: some })).toBe(session);
  expect(valuesNow.director({ state: 'ready', values: [] })).toBeNull();
  expect(valuesNow.director({ state: 'catching_up', values: [] })).toBeNull();
  expect(valuesNow.director({ state: 'loading', values: [] })).toBeUndefined();
  expect(valuesNow.boxName(some, box)).toBe('harbour');
  expect(valuesNow.boxName(some, 'another')).toBeUndefined();
});

const named = (value: unknown): [string, object] => ['setting', { name: `box/${box}/name`, value }];
const info: [string, object] = ['box.info', { name: 'desk', version: '3.0.0', features: [] }];

test.each<[string, [string, object][], string | undefined]>([
  ['the name a person gave it wins', [info, named('Harbour')], 'Harbour'],
  ['it is known without the box, which may be asleep', [named('Harbour')], 'Harbour'],
  ['without it the box goes by its computer', [info, named(null)], 'desk'],
  ['one that cannot be shown is none', [info, named('\u200B')], 'desk'],
  ['one that makes no sense is none', [info, named(5)], 'desk'],
  ['nothing in it turns the writing round', [named('a\u202Eb\nc')], 'ab c'],
  ['a box may have none', [named(null)], undefined],
])('what a box is called: %s', (_, all, name) => {
  expect(valuesNow.boxName(values(...all), box)).toBe(name);
});

test('the name of one box is not that of another', () => {
  const other = 'boxB-boxB_boxB-boxB_02';
  const some = values(['setting', { name: `box/${other}/name`, value: 'Harbour' }], info);
  expect(valuesNow.boxName(some, box)).toBe('desk');
  expect(valuesNow.boxName(some, other)).toBe('Harbour');
});

test('two boxes that are called the same can be told apart', () => {
  const other = 'boxB-boxB_boxB-boxB_02';
  const ofOther = values(info).map((one) => Object.assign(one, { box: other }));
  const both = [...values(info), ...ofOther];
  expect(valuesNow.boxName(both, box)).toBe(`desk (${box.slice(0, 6)})`);
  expect(valuesNow.boxName(both, other)).toBe('desk (boxB-b)');
  const renamed = [...values(named('Harbour')), ...both];
  expect(valuesNow.boxName(renamed, box)).toBe('Harbour');
  expect(valuesNow.boxName(renamed, other)).toBe('desk');
});
