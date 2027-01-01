// @vitest-environment happy-dom
import type { ChangedFile, Requests } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { DetailsPage } from '../../test/details-page.ts';
import { detailsPage } from '../../test/details-page.ts';
import { fileIconIn } from '../../test/file-icon-in.ts';
import { box as home } from '../../test/hand-line.ts';
import { idOf } from '../../test/made-row.ts';

type List = Requests['diff.list']['result'];
type Whole = Requests['diff.file']['result'];

const code: ChangedFile = { path: 'src/a.ts', kind: 'changed', added: 2, removed: 1 };
const moved: ChangedFile = { path: 'b.md', kind: 'renamed', was: 'c.md', added: 0, removed: 0 };
const both: List = { files: [code, moved], since: 'main' };
const now = (line: string): Whole => ({
  file: code,
  pieces: [{ before: 4, after: 4, lines: [' same', '-old', `+${line}`] }],
});

const answers = async (one: DetailsPage, method: string, said: List | Whole): Promise<void> => {
  one.box(() => {
    one.seam.line.answer(one.seam.line.last(method), said);
  });
  await one.settled();
};
const refuses = async (one: DetailsPage, method: string, why: string): Promise<void> => {
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last(method), why);
  });
  await one.settled();
};
const asked = ({ seam }: DetailsPage, method: string): number => seam.line.asked(method).length;
const row = ({ page }: DetailsPage, path: string): HTMLElement => {
  const found = page.querySelector<HTMLElement>(`[data-path="${path}"]`);
  if (found === null) throw new Error(`there is no row ${path}`);
  return found;
};
const press = (one: DetailsPage, path: string): void => {
  row(one, path).focus();
  one.box(() => {
    row(one, path).click();
  });
};
const diff = ({ page }: DetailsPage): string => page.querySelector('.diff')?.textContent ?? '';

// At the tab, with these files in it.
const atList = async (list = both, options: Parameters<typeof detailsPage>[1] = {}) => {
  const one = detailsPage({}, { isPhone: true, ...options });
  one.click('Changes');
  await answers(one, 'diff.list', list);
  return one;
};
const atFile = async (options: Parameters<typeof detailsPage>[1] = {}) => {
  const one = await atList(both, options);
  press(one, code.path);
  await answers(one, 'diff.file', now('new'));
  return one;
};

test('the files of a session, with what became of each and since when', async () => {
  const one = detailsPage();
  expect(asked(one, 'diff.list')).toBe(0);
  one.click('Changes');
  expect(one.text()).toContain('Loading.');
  expect(one.seam.line.last('diff.list').params).toEqual({ session: idOf('one') });
  await answers(one, 'diff.list', both);
  expect(one.text()).toContain('Since this session left main, committed or not.');
  expect(row(one, 'src/a.ts').textContent).toContain('2 lines added, 1 line taken away');
  expect(row(one, 'b.md').textContent).toContain('Renamed from c.md');
  expect([row(one, 'src/a.ts'), row(one, 'b.md')].map((each) => fileIconIn(each))).toEqual([
    'ts',
    'md',
  ]);
  expect(one.text()).not.toContain('Loading.');
});

test('a link and a repo in the repo do not have the icon of what their names say', async () => {
  const link: ChangedFile = { ...code, path: 'latest.ts', type: 'link' };
  const repo: ChangedFile = { ...code, path: 'tools.ts', type: 'repo' };
  const one = await atList({ files: [link, repo] });
  expect([link, repo].map(({ path }) => fileIconIn(row(one, path)))).toEqual(['plain', 'folder']);
});

test('no files, and a folder that is held against its last commit', async () => {
  const one = await atList({ files: [] });
  expect(one.text()).toContain('What is not committed in the folder of this session.');
  expect(one.text()).toContain('No changes yet.');
});

test('a list that is cut or may name files that are the same says so', async () => {
  const one = await atList({ files: [code], cut: true, filtered: true });
  expect(one.text()).toContain('There are more files than the 1 shown here.');
  expect(one.text()).toContain('Files kept by Git LFS may be listed though they are the same.');
});

test('a file takes the place of the list, and the way back leads to its row', async () => {
  const one = await atList();
  press(one, 'b.md');
  expect(one.seam.line.last('diff.file').params).toEqual({
    session: idOf('one'),
    path: 'b.md',
    was: 'c.md',
  });
  expect(one.page.querySelector('[data-path]')).toBeNull();
  expect(document.activeElement?.textContent).toBe('b.md');
  await answers(one, 'diff.file', { file: moved, pieces: [] });
  expect(one.text()).toContain('Only its name is another.');
  one.click('All files');
  expect(document.activeElement).toBe(row(one, 'b.md'));
});

test('another tab shuts the file, so that Back does not lead from what is not there', async () => {
  const one = await atFile();
  expect(one.parts.navigation.now().isFile).toBe(true);
  one.click('Overview');
  expect(one.parts.navigation.now()).toMatchObject({ isDetails: true, isFile: undefined });
  one.click('Changes');
  expect(one.page.querySelector('.diff')).toBeNull();
});

test('the lines of a file have their signs, and where they stand', async () => {
  const one = await atFile();
  expect(diff(one)).toBe('From line 4 same-old+new');
  expect(one.page.querySelector('.diff ins')?.textContent).toBe('+new');
  expect(one.page.querySelector('.diff del')?.textContent).toBe('-old');
});

test('a file that is cut says so', async () => {
  const one = await atList();
  press(one, code.path);
  await answers(one, 'diff.file', { ...now('new'), cut: true });
  expect(one.text()).toContain('There is more in this file than is shown here.');
});

test('a file that changes while it is read stays, until somebody asks for the newest', async () => {
  const one = await atFile();
  one.goesOn({ turn: { id: 'turn-2', openedBy: 'message' } });
  await answers(one, 'diff.file', now('new'));
  expect(one.text()).not.toContain('This file has changed since you opened it.');
  one.goesOn({ turn: { id: 'turn-2', openedBy: 'message', ended: 9 } });
  await answers(one, 'diff.file', now('newest'));
  expect(one.text()).toContain('This file has changed since you opened it.');
  expect(diff(one)).not.toContain('+newest');
  one.click('Show the newest');
  expect(diff(one)).toContain('+newest');
  expect(one.text()).not.toContain('This file has changed since you opened it.');
});

test('Look again shows what there is now, and is not asked twice at once', async () => {
  const one = await atFile();
  one.click('Look again');
  one.click('Look again');
  expect(asked(one, 'diff.file')).toBe(2);
  await answers(one, 'diff.file', now('newest'));
  expect(diff(one)).toContain('+newest');
});

test('a file that is no longer changed says so, and what was shown stays', async () => {
  const one = await atFile();
  one.click('Look again');
  await refuses(one, 'diff.file', 'not_found');
  expect(one.text()).toContain(
    'This is no longer one of the changed files. What you see may be old.',
  );
  expect(diff(one)).toContain('+new');
});

test('the list is read again when a turn begins and ends, and not for each word of it', async () => {
  const one = await atList();
  one.goesOn({ turn: { id: 'turn-2', openedBy: 'message' } });
  one.goesOn({ turn: { id: 'turn-2', openedBy: 'message' }, model: 'large' });
  expect(asked(one, 'diff.list')).toBe(2);
  one.goesOn({ turn: { id: 'turn-2', openedBy: 'message', ended: 9 } });
  expect(asked(one, 'diff.list')).toBe(3);
  await answers(one, 'diff.list', { files: [moved] });
  expect(one.page.querySelectorAll('[data-path]')).toHaveLength(1);
});

test('a box that is asleep says so, and is asked again once it wakes', async () => {
  const one = detailsPage({}, { isAwake: false });
  one.click('Changes');
  await refuses(one, 'diff.list', 'away');
  expect(one.text()).toContain('Its box is asleep or cannot be reached.');
  one.box(() => {
    one.seam.line.live('boxes', { box: home, awake: true });
  });
  await answers(one, 'diff.list', both);
  expect(one.text()).not.toContain('Its box is asleep');
  expect(row(one, 'b.md')).toBeDefined();
});

test('without a connection it says what it waits for', () => {
  const one = detailsPage();
  one.click('Changes');
  one.box(() => {
    one.seam.line.events.closed();
  });
  expect(one.text()).toContain('There is no connection. This is read once there is one.');
});

test('beside the chat a file opens in the panel, and made big the list is beside it', async () => {
  const one = await atFile({ isPhone: false, isRoomy: true });
  expect(one.parts.navigation.now().isFile).toBeUndefined();
  expect(one.page.querySelector('[data-path]')).toBeNull();
  one.click('Expand details');
  expect(row(one, 'src/a.ts').getAttribute('aria-current')).toBe('true');
  expect(row(one, 'b.md').getAttribute('aria-current')).toBeNull();
  expect(one.page.textContent).not.toContain('All files');
  press(one, 'b.md');
  await answers(one, 'diff.file', { file: moved, pieces: [] });
  expect(one.page.querySelector('.path')?.textContent).toBe('b.md');
  expect(row(one, 'b.md').getAttribute('aria-current')).toBe('true');
});

test('made big with no file opened, the first one is shown', async () => {
  const one = await atList(both, { isPhone: false, isRoomy: true });
  expect(asked(one, 'diff.file')).toBe(0);
  one.click('Expand details');
  expect(one.seam.line.last('diff.file').params).toMatchObject({ path: 'src/a.ts' });
});

test('another session does not show the file of this one', async () => {
  const one = await atFile({ isPhone: false, isRoomy: true });
  one.box(() => {
    one.parts.navigation.open(idOf('two'));
  });
  expect(one.page.querySelector('.path')).toBeNull();
  expect(one.seam.line.last('diff.list').params).toEqual({ session: idOf('two') });
});

test('a file that is still open beside the chat leaves the focus where it is', async () => {
  const one = await atFile({ isPhone: false, isRoomy: true });
  expect(document.activeElement).toBe(one.page.querySelector('.path'));
  one.click('Overview');
  one.button('Changes').focus();
  one.click('Changes');
  expect(one.page.querySelector('.path')?.textContent).toBe('src/a.ts');
  expect(document.activeElement).toBe(one.button('Changes'));
});

test('Show the newest gives the focus to the title, as the button is gone', async () => {
  const one = await atFile();
  one.goesOn({ turn: { id: 'turn-2', openedBy: 'message' } });
  await answers(one, 'diff.file', now('newest'));
  one.button('Show the newest').focus();
  one.click('Show the newest');
  expect(document.activeElement).toBe(one.page.querySelector('.path'));
});
