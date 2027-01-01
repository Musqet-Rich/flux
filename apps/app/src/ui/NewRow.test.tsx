// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { choosers } from '../../test/choosers.ts';
import { box as home } from '../../test/hand-line.ts';
import { madeInfo, madeOffers } from '../../test/made-offers.ts';
import { noon } from '../../test/made-row.ts';
import type { NewPage } from '../../test/new-screen.ts';
import { newScreen, onScreen, second } from '../../test/new-screen.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const { choose } = choosers;
const byAddress = 'A repo by its address…';
const web = { repo: { remote: 'example.com/team/web' }, folder: '/work/web', branch: 'main' };

const row = ({ page }: NewPage): string[] =>
  [...page.querySelectorAll('.quiet')].map((one) => one.getAttribute('aria-label') ?? '');
const inMenu = ({ page }: NewPage, label: string): string =>
  choosers.of(page, label).closest('.new-menu')?.textContent ?? '';
const shownIn = ({ page }: NewPage, name: string): string[] =>
  [...page.querySelectorAll(`.quiet[aria-label^="${name}"] .ell`)].map((one) => one.textContent);
const marks = ({ page }: NewPage): number => page.querySelectorAll('.quiet .icon-warning').length;

const knows = (one: NewPage, features = ['worktree'], name = 'Harbour'): void => {
  one.says(['box.info', { ...madeInfo(name, [madeOffers()]), features }]);
};
const lists = async (one: NewPage, answer: object): Promise<void> => {
  await act(async () => {
    one.seam.line.answer(one.seam.line.last('box.repos'), answer);
    await Promise.resolve();
  });
};
const hasWeb = { repos: [web] };
const withRepos = async (answer: object = hasWeb): Promise<NewPage> => {
  const one = newScreen();
  knows(one);
  await lists(one, answer);
  return one;
};
const isAwake = (one: NewPage, box: string, awake: boolean): void => {
  one.box(() => {
    one.seam.line.live('boxes', { box, awake });
  });
};

test('one box is not named, and nothing chosen is said to be the default', async () => {
  const one = await withRepos();
  expect(row(one)).toEqual([
    'Repo: No repo',
    "Model: Large, the agent's own default; effort, the agent's own default",
    'More',
  ]);
  expect(shownIn(one, 'Model')).toEqual(['Large', 'Default']);
  expect(marks(one)).toBe(0);
  // The same words come up under the mouse.
  const titles = [...one.page.querySelectorAll('.quiet')].map((each) => each.getAttribute('title'));
  expect(titles).toEqual(row(one));
});

test('with more boxes the one that is meant comes first, and one that is away says so', async () => {
  const one = await withRepos();
  isAwake(one, second, true);
  expect(row(one)[0]).toBe('Box: Harbour');
  choose(one.page, 'Box', 'Box box-bo');
  expect(one.parts.fresh.box.now()).toBe(second);
  isAwake(one, second, false);
  expect(row(one)[0]).toBe('Box: Box box-bo (away)');
  // Its name may be too long for the row.
  expect(onScreen(one)).toContain('Box box-bo is away. A session starts when it is back.');
});

test('the only box is away: that stands on the screen', async () => {
  const one = await withRepos();
  isAwake(one, home, false);
  expect(onScreen(one)).toContain('Harbour is away. A session starts when it is back.');
});

test('a model and an effort from the settings are said to be from there, in the menu too', () => {
  const one = newScreen();
  knows(one);
  one.says(
    ['setting', { name: 'model/claude', value: 'middle' }],
    ['setting', { name: 'effort/claude', value: 'low' }],
  );
  expect(row(one)[1]).toBe(
    'Model: Middle, the default from Settings; effort Low, the default from Settings',
  );
  expect(inMenu(one, 'Model')).toContain('Default: MiddleChosen in Settings, Defaults.');
  expect(inMenu(one, 'Model')).toContain('MiddleFor most work');
});

test('the default of the agent is in the menu once, and with it nothing is chosen', () => {
  const one = newScreen();
  const [first, ...others] = madeOffers().models;
  const own = { ...first, name: 'Default', about: 'Large, for most work' } as (typeof others)[0];
  one.says(['box.info', madeInfo('Harbour', [madeOffers({ models: [own, ...others] })])]);
  const lines = [...choosers.of(one.page, 'Model').querySelectorAll('label')];
  expect(lines.map(({ textContent }) => textContent)).toEqual([
    "Default: made-largeThe agent's own choice. Large, for most work",
    'MiddleFor most work',
    'Small',
  ]);
  choose(one.page, 'Model', 'Small');
  choose(one.page, 'Model', 'Default: made-large');
  expect(one.parts.fresh.choice.now()?.model).toBeNull();
});

test('a model that is missing on the box is told on the screen', () => {
  const one = newScreen();
  knows(one);
  one.says(['setting', { name: 'model/claude', value: 'huge' }]);
  expect(onScreen(one)).toContain('Harbour does not have the model huge');
  expect(row(one)[1]).toContain("Large, the agent's own default");
});

test('a repo, its branch and another folder are in the row', async () => {
  const one = await withRepos();
  choose(one.page, 'Repo', 'web');
  one.type('Branch', 'mend/cart');
  expect(row(one)[0]).toBe('Repo: web, on the branch mend/cart');
  expect(shownIn(one, 'Repo')).toEqual(['web', 'mend/cart']);
  one.inFolder('/work/shop');
  expect(row(one)[0]).toBe('Repo: the folder /work/shop');
  expect(shownIn(one, 'Repo')).toEqual(['shop']);
  choose(one.page, 'Repo', 'No repo');
  expect(row(one)[0]).toBe('Repo: No repo');
  expect(one.parts.fresh.folder.now()).toBe('');
});

test('a box that has not said which models it has: that stands on the screen', () => {
  const one = newScreen();
  one.says(['box.info', madeInfo('Harbour')]);
  expect(onScreen(one)).toContain('Harbour has not said which models it has');
  expect(onScreen(one)).toContain('It starts with the default.');
});

test.each([
  ['in the sheet of a phone, as that makes the screen silent', true, 'OUTPUT'],
  ['only on the screen beside a menu', false, 'DIV'],
])('a mistake is said aloud %s', (_, isPhone, tag) => {
  const one = newScreen({ isPhone });
  one.click('New');
  knows(one);
  one.inFolder('work');
  expect(one.page.querySelector('.new-menu .note.bad')?.tagName).toBe(tag);
});

test('what was typed is there again once its line is, and what is not chosen is not sent', async () => {
  const one = await withRepos();
  one.type('Message', 'Go');
  one.inFolder('/work/shop');
  choose(one.page, 'Repo', 'No repo');
  choose(one.page, 'Repo', 'Another folder…');
  expect(one.field('Folder').value).toBe('/work/shop');
  choose(one.page, 'Repo', 'web');
  one.type('Branch', 'mend/cart');
  choose(one.page, 'Repo', byAddress);
  one.type('Address', 'example.com/team/shop');
  expect(one.field('Branch').value).toBe('');
  choose(one.page, 'Repo', 'web');
  expect(one.field('Branch').value).toBe('mend/cart');
  choose(one.page, 'Repo', byAddress);
  expect(one.field('Address').value).toBe('example.com/team/shop');
  choose(one.page, 'Repo', 'No repo');
  one.click('Start');
  expect(one.opens()).toHaveLength(1);
  expect(one.opens()[0]?.args).not.toHaveProperty('repo');
  expect(one.opens()[0]?.args).not.toHaveProperty('branch');
});

test('a model and an effort are there again after a look at another tool, or at another model', () => {
  const one = newScreen();
  one.says(['box.info', madeInfo('Harbour', [madeOffers(), madeOffers({ id: 'pi' })])]);
  choose(one.page, 'Model', 'Middle');
  choose(one.page, 'Effort', 'Low');
  choose(one.page, 'Coding tool', 'Pi 1.0.0');
  expect(shownIn(one, 'Model')).toEqual(['Pi', 'Large', 'Default']);
  choose(one.page, 'Coding tool', 'Claude Code 1.0.0');
  expect(shownIn(one, 'Model')).toEqual(['Middle', 'Low']);
  // This one has no efforts.
  choose(one.page, 'Model', 'Small');
  expect(shownIn(one, 'Model')).toEqual(['Small']);
  choose(one.page, 'Model', 'Middle');
  expect(shownIn(one, 'Model')).toEqual(['Middle', 'Low']);
});

test('what does no harm is said only in the menu: where it starts, and that it looks for the repos', async () => {
  const one = newScreen();
  knows(one);
  expect(inMenu(one, 'Repo')).toContain('Looking for the repos on Harbour.');
  expect(inMenu(one, 'Repo')).toContain('Starts in the folder above your repos.');
  await lists(one, { repos: [web] });
  choose(one.page, 'Repo', 'web');
  expect(inMenu(one, 'Repo')).toContain('Starts in its own worktree of web');
  expect(onScreen(one)).not.toMatch(/Looking|Starts in|Git ignores/u);
  expect(marks(one)).toBe(0);
});

test('a list that was cut has a mark with a name, and its sentence in the menu', async () => {
  const one = await withRepos({ repos: [web], cut: true });
  expect(row(one)[0]).toBe('Repo: No repo. there may be more repos');
  expect(marks(one)).toBe(1);
  expect(inMenu(one, 'Repo')).toContain('so there may be repos that are not listed.');
});

test('a list that failed has a mark, and the sentence stands on the screen with the way on', async () => {
  const one = newScreen();
  knows(one);
  await act(async () => {
    one.seam.line.refuse(one.seam.line.last('box.repos'), 'failed');
    await Promise.resolve();
  });
  expect(row(one)[0]).toBe('Repo: No repo. the repos cannot be listed');
  expect(marks(one)).toBe(1);
  expect(onScreen(one)).toContain("The repos on Harbour can't be listed now");
  expect(onScreen(one)).toContain('Look for the repos again');
});

test('a box that is too old for repos says so on the screen', () => {
  const one = newScreen();
  knows(one, []);
  expect(onScreen(one)).toContain('Flux on Harbour is too old to start in a repo.');
});

test.each<[string, (one: NewPage) => void, string]>([
  [
    'a path that is not whole',
    (one) => {
      one.inFolder('work');
    },
    'Write the whole path of the folder, from the first / on.',
  ],
  [
    'an address that is none',
    (one) => {
      choose(one.page, 'Repo', byAddress);
      one.type('Address', 'the web one');
    },
    'This is not the address of a repo.',
  ],
  [
    'an address that is not written yet',
    (one) => {
      choose(one.page, 'Repo', byAddress);
    },
    'Write or paste the address of the repo.',
  ],
  [
    'a branch that is none',
    (one) => {
      choose(one.page, 'Repo', 'web');
      one.type('Branch', 'a b');
    },
    'Git allows no branch of this name.',
  ],
])(
  'what holds Start is on the screen in red, and has a mark with the same words: %s',
  async (_, act_, words) => {
    const one = await withRepos();
    act_(one);
    const red = [...one.page.querySelectorAll('.fresh > .note.bad')].map((all) => all.textContent);
    expect(red.join(' ')).toContain(words);
    expect(row(one)[0]).toContain(words);
    expect(marks(one)).toBe(1);
  },
);
