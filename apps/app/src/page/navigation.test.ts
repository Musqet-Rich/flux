import { expect, test } from 'vitest';

import { idOf } from '../../test/made-row.ts';
import type { Navigation, Page } from './navigation.ts';
import { navigation } from './navigation.ts';

// A page's history by hand.
const page = (hash = ''): Page & { steps: { state: unknown; hash: string }[] } => {
  const steps = [{ state: null as unknown, hash }];
  const heard: (() => void)[] = [];
  const last = (): { state: unknown; hash: string } => steps.at(-1) ?? { state: null, hash: '' };
  const goBack = (by: number): void => {
    steps.splice(-by, by);
    for (const tell of heard) tell();
  };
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
        goBack(1);
      },
      go: (by = 0) => {
        goBack(-by);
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

const hashes = ({ steps }: ReturnType<typeof page>): string[] => steps.map(({ hash }) => hash);

test('the settings lie over what is open, and leave it as it is', () => {
  const window = page(at(one));
  const to = navigation(window);
  to.openSettings();
  expect(to.now()).toEqual({ session: one, isChat: true, settings: { page: undefined } });
  to.openSettings('defaults');
  to.openSettings('appearance');
  expect(to.now().settings).toEqual({ page: 'appearance' });
  expect(hashes(window)).toEqual([at(one), '#/settings', '#/settings/appearance']);
  to.closeSettings();
  expect(to.now()).toMatchObject({ session: one, isChat: true, settings: undefined });
  expect(hashes(window)).toEqual([at(one)]);
  to.closeSettings();
  expect(hashes(window)).toEqual([at(one)]);
});

test('back leads from a page of the settings to the menu, and from there to the page', () => {
  const window = page();
  const to = navigation(window);
  to.openSettings();
  to.openSettings('defaults');
  to.backToMenu();
  expect(to.now().settings).toEqual({ page: undefined });
  to.backToMenu();
  expect(hashes(window)).toEqual(['', '#/settings']);
  window.history.back();
  expect(to.now().settings).toBeUndefined();
});

test('a reload stays in the settings, and the ways out of them still work', () => {
  const window = page(at(one));
  navigation(window).openSettings();
  navigation(window).openSettings('defaults');
  const again = navigation(window);
  expect(again.now().settings).toEqual({ page: 'defaults' });
  again.closeSettings();
  expect(again.now()).toMatchObject({ session: one, isChat: true, settings: undefined });
  expect(hashes(window)).toEqual([at(one)]);
});

test('settings opened by their address go to the menu and to the list, and do not leave', () => {
  const window = page('#/settings/appearance');
  const to = navigation(window);
  to.backToMenu();
  expect(hashes(window)).toEqual(['#/settings']);
  to.openSettings('defaults');
  to.backToMenu();
  expect(hashes(window)).toEqual(['#/settings']);
  to.closeSettings();
  expect(to.now()).toMatchObject({ isChat: false, settings: undefined });
  expect(hashes(window)).toEqual(['#/']);
  expect(navigation(page('#/settings/<img>')).now().settings).toBeUndefined();
  expect(navigation(page('#/settings/')).now().settings).toEqual({ page: undefined });
});

test('a second Escape or click before the browser has gone back does not go further', () => {
  const window = page();
  const waiting: (() => void)[] = [];
  const { go } = window.history;
  window.history.go = (by) => {
    waiting.push(() => {
      go(by);
    });
  };
  window.history.back = () => {
    window.history.go(-1);
  };
  const goes = (): void => {
    for (const step of waiting.splice(0)) step();
  };
  const to = navigation(window);
  to.open(one);
  to.openSettings();
  to.openSettings('defaults');
  to.backToMenu();
  to.backToMenu();
  goes();
  expect(hashes(window)).toEqual(['', at(one), '#/settings']);
  to.closeSettings();
  to.closeSettings();
  goes();
  expect(hashes(window)).toEqual(['', at(one)]);
  // The next time counts again, and it is the same for the details.
  to.openSettings();
  to.closeSettings();
  goes();
  to.openDetails();
  to.closeDetails();
  to.closeDetails();
  goes();
  expect(hashes(window)).toEqual(['', at(one)]);
});

test('the details of a session lie over its chat, stay over a reload and go back to it', () => {
  const window = page();
  const to = navigation(window);
  to.openDetails();
  expect(hashes(window)).toEqual(['']);
  to.open(one);
  to.openDetails();
  to.openDetails();
  expect(to.now()).toMatchObject({ session: one, isChat: true, isDetails: true });
  expect(hashes(window)).toEqual(['', at(one), `${at(one)}/details`]);
  const again = navigation(window);
  expect(again.now()).toMatchObject({ session: one, isDetails: true });
  again.closeDetails();
  expect(again.now().isDetails).toBeUndefined();
  expect(hashes(window)).toEqual(['', at(one)]);
});

test('the details of one session do not stay open over another', () => {
  const window = page();
  const to = navigation(window);
  to.open(one);
  to.openDetails();
  to.open(two);
  expect(to.now()).toMatchObject({ session: two, isChat: true });
  expect(to.now().isDetails).toBeUndefined();
  expect(hashes(window).at(-1)).toBe(at(two));
});

test('details opened by their address close to the chat', () => {
  const window = page(`${at(one)}/details`);
  const to = navigation(window);
  to.closeDetails();
  expect(hashes(window)).toEqual([at(one)]);
  expect(navigation(page('#/session/x/details')).now()).toMatchObject({ isChat: false });
});

test('a file lies over the details, and Back leads from it to them and then to the chat', () => {
  const window = page();
  const to = navigation(window);
  to.open(one);
  to.openFile();
  expect(to.now().isFile).toBeUndefined();
  to.openDetails();
  to.openFile();
  to.openFile();
  const all = ['', at(one), `${at(one)}/details`, `${at(one)}/details/file`];
  expect(hashes(window)).toEqual(all);
  expect(to.now()).toMatchObject({ session: one, isDetails: true, isFile: true });
  to.closeFile();
  expect(to.now()).toMatchObject({ isDetails: true, isFile: undefined });
  to.closeFile();
  expect(hashes(window)).toEqual(all.slice(0, 3));
  window.history.back();
  expect(to.now()).toMatchObject({ session: one, isChat: true, isDetails: undefined });
});

test('details that are closed at a file leave no step of theirs behind', () => {
  const window = page();
  const to = navigation(window);
  to.open(one);
  to.openDetails();
  to.openFile();
  to.closeDetails();
  expect(to.now()).toMatchObject({ isChat: true, isDetails: undefined, isFile: undefined });
  expect(hashes(window)).toEqual(['', at(one)]);
});

test('a file over details that were opened by their address does not lead out of the page', () => {
  const window = page(`${at(one)}/details`);
  const to = navigation(window);
  to.openFile();
  to.closeFile();
  expect(hashes(window)).toEqual([`${at(one)}/details`]);
  to.openFile();
  to.closeDetails();
  expect(to.now()).toMatchObject({ session: one, isDetails: undefined, isFile: undefined });
});

test('a reload at a file leads to the details, as nobody knows any more which file it was', () => {
  const window = page();
  const to = navigation(window);
  to.open(one);
  to.openDetails();
  to.openFile();
  const again = navigation(window);
  expect(again.now()).toMatchObject({ session: one, isDetails: true, isFile: undefined });
  expect(hashes(window)).toEqual(['', at(one), `${at(one)}/details`]);
  const alone = page(`${at(one)}/details/file`);
  navigation(alone);
  expect(hashes(alone)).toEqual([`${at(one)}/details`]);
});

test('the search lies over what is open, and leaves no step behind when it leads on', () => {
  const window = page();
  const to = navigation(window);
  to.open(one);
  to.openSearch();
  to.openSearch();
  expect(to.now()).toMatchObject({ session: one, isChat: true, isSearch: true });
  expect(hashes(window)).toEqual(['', at(one), '#/search']);
  to.closeSearch();
  to.closeSearch();
  expect(hashes(window)).toEqual(['', at(one)]);
  to.openSearch();
  to.leaveSearch(() => {
    to.open(two);
  });
  expect(to.now()).toMatchObject({ session: two, isChat: true });
  expect(to.now().isSearch).toBeUndefined();
  expect(hashes(window)).toEqual(['', at(two)]);
});

test('a search that was opened by its address leads on as well', () => {
  const window = page('#/search');
  const to = navigation(window);
  expect(to.now().isSearch).toBe(true);
  to.leaveSearch(() => {
    to.openSettings('boxes');
  });
  expect(to.now()).toMatchObject({ isChat: false, settings: { page: 'boxes' } });
  expect(hashes(window)).toEqual(['#/', '#/settings/boxes']);
});
