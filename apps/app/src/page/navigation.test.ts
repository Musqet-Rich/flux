import { expect, test } from 'vitest';

import { idOf } from '../../test/made-row.ts';
import type { Navigation, Page } from './navigation.ts';
import { navigation } from './navigation.ts';

// A page's history by hand.
const page = (hash = ''): Page & { steps: { state: unknown; hash: string }[] } => {
  const steps = [{ state: null as unknown, hash }];
  const heard: (() => void)[] = [];
  const last = (): { state: unknown; hash: string } => steps.at(-1) ?? { state: null, hash: '' };
  return {
    steps,
    history: {
      get state() {
        return last().state;
      },
      pushState: (state: unknown, _title, address) => {
        steps.push({ state, hash: String(address) });
      },
      replaceState: (state: unknown, _title, address) => {
        steps.splice(-1, 1, { state, hash: String(address) });
      },
      back: () => {
        steps.pop();
        for (const tell of heard) tell();
      },
    },
    location: {
      get hash() {
        return last().hash;
      },
    },
    addEventListener: (_type, tell) => {
      heard.push(tell);
    },
  };
};

const one = idOf('one');
const two = idOf('two');
const at = (session: string): string => `#/session/${session}`;
const isAt = (to: Navigation): unknown[] => [to.now().session, to.now().isChat];

test('the list is one step back from every chat, and remembers which was open', () => {
  const window = page();
  const to = navigation(window);
  expect(isAt(to)).toEqual([undefined, false]);
  to.open(one);
  to.open(two);
  expect(isAt(to)).toEqual([two, true]);
  expect(window.steps.map(({ hash }) => hash)).toEqual(['', at(two)]);
  to.back();
  expect(isAt(to)).toEqual([two, false]);
  expect(window.steps).toHaveLength(1);
  to.back();
  expect(window.steps).toHaveLength(1);
});

test('a page opened at a chat goes to the list and does not leave', () => {
  const window = page(at(one));
  const to = navigation(window);
  expect(isAt(to)).toEqual([one, true]);
  to.back();
  expect(isAt(to)).toEqual([one, false]);
  expect(window.steps).toEqual([{ state: null, hash: '#/' }]);
});

test('an address that names no session is the list, and nothing is told twice', () => {
  const window = page('#/session/<img src=x>');
  const to = navigation(window);
  expect(isAt(to)).toEqual([undefined, false]);
  let told = 0;
  to.watch(() => {
    told += 1;
  });
  to.open(one);
  to.open(one);
  expect(told).toBe(1);
});

test('the screen for a new session has an address of its own, one step from the list', () => {
  const window = page();
  const to = navigation(window);
  to.openNew();
  expect(isAt(to)).toEqual([undefined, true]);
  expect(window.location.hash).toBe('#/new');
  expect(isAt(navigation(page('#/new')))).toEqual([undefined, true]);
  to.open(one);
  expect(window.steps).toHaveLength(2);
  to.openNew();
  expect(isAt(to)).toEqual([undefined, true]);
  to.back();
  expect(isAt(to)).toEqual([undefined, false]);
});
