// @vitest-environment happy-dom
import { act } from 'react';
import { expect, test } from 'vitest';

import { choosers } from '../../test/choosers.ts';
import { box as home } from '../../test/hand-line.ts';
import { madeInfo, madeOffers } from '../../test/made-offers.ts';
import { madeValue } from '../../test/made-value.ts';
import type { NewPage } from '../../test/new-screen.ts';
import { newScreen, onScreen, second } from '../../test/new-screen.ts';

const { choose, names, now, of } = choosers;

const web = { repo: { remote: 'example.com/team/web' }, folder: '/work/web', branch: 'main' };
const twin = { repo: { remote: 'example.com/friends/web' }, folder: '/work/twin', branch: 'trunk' };
const own = { repo: { box: home, folder: '/work/own' }, folder: '/work/own', branch: 'main' };
const noRepo = 'No repo';
const byFolder = 'Another folder…';
const byAddress = 'A repo by its address…';

const said = ({ page }: NewPage): string => page.querySelector('main')?.textContent ?? '';
const infoOf = (box: string, name: string, features: string[]): string => {
  const info = JSON.parse(madeValue(90, 'box.info', madeInfo(name, [madeOffers()]))) as {
    body: object;
  };
  return JSON.stringify({ ...info, log: `${box}.run9`, body: { ...info.body, features } });
};
const features = (one: NewPage, box: string, name: string, all = ['worktree']): void => {
  one.box(() => {
    one.seam.line.entries(infoOf(box, name, all));
  });
};
// What waits for an answer goes on after it.
const settled = async (change: () => void): Promise<void> => {
  await act(async () => {
    change();
    await Promise.resolve();
  });
};
const answers = async (one: NewPage, repos: object[], more: object = {}): Promise<void> => {
  await settled(() => {
    one.seam.line.answer(one.seam.line.last('box.repos'), { repos, ...more });
  });
};
const refuses = async (one: NewPage, code: string): Promise<void> => {
  await settled(() => {
    one.seam.line.refuse(one.seam.line.last('box.repos'), code);
  });
};
// The screen on a box that knows worktrees, and has said which repos it has.
const withRepos = async (...repos: object[]): Promise<NewPage> => {
  const one = newScreen();
  features(one, home, 'Harbour');
  await answers(one, repos);
  return one;
};
const goTo = (one: NewPage, box: string): void => {
  act(() => {
    one.parts.fresh.box.set(box);
  });
};
const start = (one: NewPage): unknown => {
  one.type('Message', 'Go');
  one.click('Start');
  return one.seam.line.asked('command.send').at(-1)?.params;
};

test('a repo of the box is chosen from its list, and gets a worktree of its own', async () => {
  const one = await withRepos(web, own);
  expect(names(one.page, 'Repo')).toEqual([noRepo, 'own', 'web', byAddress, byFolder]);
  expect(now(one.page, 'Repo')).toBe(noRepo);
  choose(one.page, 'Repo', 'web');
  expect(said(one)).toContain('Starts in its own worktree of web, from the latest main.');
  expect(said(one)).toContain('Files that Git ignores');
  expect(() => one.field('Folder')).toThrow('there is no field');
  expect(start(one)).toMatchObject({
    to: home,
    needs: ['worktree'],
    args: { repo: { remote: 'example.com/team/web' } },
  });
  expect(one.opens()[0]?.args).not.toHaveProperty('worktree');
  expect(one.opens()[0]?.args).not.toHaveProperty('branch');
});

test('one without a remote is named by its folder, and asks for the worktree', async () => {
  const one = await withRepos(web, own);
  choose(one.page, 'Repo', 'own');
  expect(said(one)).toContain('Starts in its own worktree of own, from its main.');
  expect(start(one)).toMatchObject({
    needs: ['worktree'],
    args: { repo: { box: home, folder: '/work/own' }, worktree: true },
  });
});

test('without a repo nothing is needed of the box', async () => {
  const one = await withRepos(web);
  expect(start(one)).not.toHaveProperty('needs');
  expect(one.opens()[0]?.args).not.toHaveProperty('repo');
});

test('two of one name are told apart, and another repo takes the branch away', async () => {
  const one = await withRepos(web, twin);
  expect(names(one.page, 'Repo').slice(1, 3)).toEqual([
    'example.com/friends/web',
    'example.com/team/web',
  ]);
  choose(one.page, 'Repo', 'example.com/friends/web');
  one.type('Branch', ' mend/login ');
  expect(said(one)).toContain('on the branch mend/login, or one beside it if that is in use.');
  choose(one.page, 'Repo', 'example.com/team/web');
  expect(one.field('Branch').value).toBe('');
  one.type('Branch', 'mend/cart');
  expect(start(one)).toMatchObject({ args: { repo: web.repo, branch: 'mend/cart' } });
});

test('of an address only the name goes out, whatever stands in it', async () => {
  const one = await withRepos(web);
  choose(one.page, 'Repo', byAddress);
  expect(said(one)).toContain('Write or paste the address of the repo.');
  start(one);
  expect(one.opens()).toEqual([]);
  one.type('Address', 'the web one');
  expect(said(one)).toContain('This is not the address of a repo.');
  expect(one.field('Address').getAttribute('aria-invalid')).toBe('true');
  one.click('Start');
  expect(one.opens()).toEqual([]);
  one.type('Address', 'https://me:made-up-token@example.com/team/shop.git'); // secrets-allow: made up
  expect(said(one)).toContain('The repo example.com/team/shop. Only this name is sent.');
  one.click('Start');
  expect(one.opens()[0]?.args).toMatchObject({ repo: { remote: 'example.com/team/shop' } });
  one.ends(String(one.opens()[0]?.id), 'failed', 'not_possible');
  expect(said(one)).toContain('The repo example.com/team/shop is not there on Harbour.');
  const kept = [one.seam.lines.map(({ sent }) => sent), one.parts.connection.commands.now()];
  expect(JSON.stringify(kept)).not.toContain('made-up-token');
  expect(said(one)).not.toContain('made-up-token');
});

test.each(['not_possible', 'unsupported'])(
  'what was refused as %s goes once another repo is meant',
  async (code) => {
    const one = await withRepos(web);
    choose(one.page, 'Repo', 'web');
    start(one);
    one.ends(String(one.opens()[0]?.id), 'failed', code);
    expect(said(one)).toContain('Your message is still here.');
    choose(one.page, 'Repo', noRepo);
    expect(said(one)).not.toContain('Your message is still here.');
  },
);

test('a repo with a remote goes along to another box, and one that is a folder does not', async () => {
  const one = await withRepos(web, own);
  one.box(() => {
    one.seam.line.live('boxes', { box: second, awake: true });
  });
  features(one, second, 'Attic');
  choose(one.page, 'Repo', 'web');
  goTo(one, second);
  expect(one.seam.line.last('box.repos').to).toBe(second);
  await answers(one, []);
  expect(now(one.page, 'Repo')).toBe('web');
  goTo(one, home);
  await answers(one, [web, own]);
  choose(one.page, 'Repo', 'own');
  goTo(one, second);
  expect(now(one.page, 'Repo')).toBe('own (not there)');
  expect(said(one)).toContain('own is only a folder on another box, so Attic does not have it.');
  start(one);
  expect(one.opens()).toEqual([]);
});

test('an address in the field of the branch goes nowhere, nor does what git refuses', async () => {
  const one = await withRepos(web);
  choose(one.page, 'Repo', 'web');
  for (const branch of [
    'https://me:made-up-token@example.com/team/web', // secrets-allow: made up
    '-d',
    'a..b',
    'a b',
  ]) {
    one.type('Branch', branch);
    expect(one.field('Branch').getAttribute('aria-invalid')).toBe('true');
    expect(said(one)).toContain('Git allows no branch of this name.');
    expect(said(one)).not.toContain(branch);
    start(one);
    expect(one.opens()).toEqual([]);
  }
  one.type('Branch', 'mend/cart');
  expect(one.field('Branch').getAttribute('aria-invalid')).toBe('false');
  expect(said(one)).toContain('That branch has to be there already.');
  expect(start(one)).toMatchObject({ args: { repo: web.repo, branch: 'mend/cart' } });
  expect(JSON.stringify(one.seam.lines.map(({ sent }) => sent))).not.toContain('made-up-token');
});

test('a repo stays chosen on a box that is too old for it, and holds Start until it is let go', async () => {
  const one = await withRepos(web);
  one.box(() => {
    one.seam.line.live('boxes', { box: second, awake: true });
  });
  choose(one.page, 'Repo', 'web');
  // It has not said yet what it can do.
  goTo(one, second);
  expect(said(one)).toContain('A session cannot start in web on ');
  features(one, second, 'Attic', []);
  expect(names(one.page, 'Repo')).toEqual([noRepo, 'web (not there)', byFolder]);
  expect(now(one.page, 'Repo')).toBe('web (not there)');
  expect(said(one)).toContain('A session cannot start in web on Attic.');
  expect(said(one)).not.toContain('Starts in its own worktree');
  start(one);
  expect(one.opens()).toEqual([]);
  // Back on the first box nothing is lost.
  goTo(one, home);
  await answers(one, [web]);
  expect(now(one.page, 'Repo')).toBe('web');
  goTo(one, second);
  choose(one.page, 'Repo', noRepo);
  expect(said(one)).toContain('Starts in the folder above your repos.');
  expect(start(one)).toMatchObject({ to: second });
  expect(one.opens()[0]?.args).not.toHaveProperty('repo');
});

test('a box that is too old for it offers none, and says so', () => {
  const one = newScreen();
  features(one, home, 'Harbour', []);
  expect(names(one.page, 'Repo')).toEqual([noRepo, byFolder]);
  expect(said(one)).toContain('Flux on Harbour is too old to start in a repo.');
  expect(one.seam.line.asked('box.repos')).toEqual([]);
  one.inFolder('/work/web');
});

test('until the list is there all else works, and then what it says is not for another box', async () => {
  const one = newScreen();
  features(one, home, 'Harbour');
  features(one, second, 'Attic');
  one.box(() => {
    one.seam.line.live('boxes', { box: second, awake: true });
  });
  expect(said(one)).toContain('Looking for the repos on Harbour.');
  expect(names(one.page, 'Repo')).toEqual([noRepo, byAddress, byFolder]);
  const late = one.seam.line.last('box.repos');
  goTo(one, second);
  await settled(() => {
    one.seam.line.answer(late, { repos: [web] });
  });
  expect(names(one.page, 'Repo')).toEqual([noRepo, byAddress, byFolder]);
  expect(said(one)).toContain('Looking for the repos on Attic.');
});

test('a list that fails is said, and can be asked for again', async () => {
  const one = newScreen();
  features(one, home, 'Harbour');
  await refuses(one, 'away');
  expect(said(one)).toContain("The repos on Harbour can't be listed now");
  one.click('Look for the repos again');
  expect(one.seam.line.asked('box.repos')).toHaveLength(2);
  await answers(one, [web]);
  expect(names(one.page, 'Repo')).toContain('web');
  expect(() => one.button('Look for the repos again')).toThrow('there is no button');
});

test.each([
  ['some', [web]],
  ['none', []],
])('a list that is cut says why, with %s in it', async (_, repos) => {
  const one = newScreen();
  features(one, home, 'Harbour');
  await answers(one, repos, { cut: true });
  expect(said(one)).toContain('Flux did not get through all folders, so there may be repos that');
  expect(said(one)).not.toContain('There is no repo');
});

test('a list that is empty says so', async () => {
  const none = await withRepos();
  expect(said(none)).toContain('There is no repo in the folder that Flux looks in on Harbour.');
});

test('a box that is away lists none, and an address is still taken for when it is back', async () => {
  const one = await withRepos(web);
  one.box(() => {
    one.seam.line.live('boxes', { box: home, awake: false });
  });
  // Once on the screen, and whole in the menu, where nothing stands before it.
  expect(onScreen(one)).toContain(
    "Harbour is away. A session starts when it is back.Its repos can't be listed until then.",
  );
  expect(onScreen(one)).not.toContain('away, so');
  expect(of(one.page, 'Repo').closest('.new-menu')?.textContent).toContain(
    "Harbour is away, so its repos can't be listed.",
  );
  choose(one.page, 'Repo', byAddress);
  one.type('Address', 'example.com/team/web');
  expect(start(one)).toMatchObject({ to: home, args: { repo: web.repo } });
});

test('an address needs no list, so nothing is said of one that failed', async () => {
  const one = newScreen();
  features(one, home, 'Harbour');
  await refuses(one, 'failed');
  expect(said(one)).toContain("The repos on Harbour can't be listed now");
  choose(one.page, 'Repo', byAddress);
  expect(said(one)).not.toContain("can't be listed");
});

test('once the session is there, the next begins without a repo', async () => {
  const one = await withRepos(web);
  choose(one.page, 'Repo', 'web');
  one.type('Branch', 'mend/cart');
  start(one);
  one.begins(String(one.opens()[0]?.id), 'new');
  expect(one.parts.fresh.repo.now()).toEqual({ is: 'none' });
  expect(one.parts.fresh.branch.now()).toBe('');
});
