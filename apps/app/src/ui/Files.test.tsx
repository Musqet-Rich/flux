// @vitest-environment happy-dom
import type { FolderFile, Requests } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import type { DetailsPage } from '../../test/details-page.ts';
import { detailsPage } from '../../test/details-page.ts';
import { fileIconIn } from '../../test/file-icon-in.ts';
import { box as here, made } from '../../test/hand-line.ts';
import { idOf } from '../../test/made-row.ts';

type Sent = Requests['files.sent']['result']['files'];
type Options = Parameters<typeof detailsPage>[1];

const session = idOf('one');
// In the folder that a box shares with its sessions, which need not be the box of this one.
const box = 'box-B_box-B_box-B_box-';
const report = {
  id: 'f1',
  name: 'report.md',
  size: 9,
  note: 'What I found',
  time: 5,
  box,
  path: 'july/report 2.md',
  version: 'v1',
};
const chart = { id: 'f2', name: 'chart.bin', size: 3, time: 4, box, path: 'chart.bin' };
const top: FolderFile[] = [
  { name: 'src', type: 'folder' },
  { name: 'a.txt', type: 'file', size: 5 },
  { name: 'latest', type: 'link' },
  { name: 'huge.iso', type: 'file', size: 30 * 1_048_576 },
];
const part = (text: string, size = text.length, version = 'v1'): object => ({
  data: btoa(text).replaceAll('=', ''),
  size,
  version,
});

const answers = async (one: DetailsPage, method: string, said: object): Promise<void> => {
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
const asked = (one: DetailsPage, method: string): unknown => one.seam.line.last(method).params;
const row = ({ page }: DetailsPage, path: string): HTMLElement => {
  const found = page.querySelector<HTMLElement>(`[data-path="${path}"]`);
  if (found === null) throw new Error(`there is no row ${path}`);
  return found;
};
const press = async (one: DetailsPage, path: string): Promise<void> => {
  row(one, path).focus();
  one.box(() => {
    row(one, path).click();
  });
  await one.settled();
};
const lines = ({ page }: DetailsPage): string => page.querySelector('.lines')?.textContent ?? '';

// At the tab, with these files in it.
const atFiles = async (sent: Sent = [report, chart], options: Options = {}) => {
  const one = detailsPage({}, { isPhone: true, ...options });
  one.click('Files');
  await answers(one, 'files.sent', { files: sent });
  await answers(one, 'files.list', { files: top });
  return one;
};

test('what was sent stands first, and then what is in the folder', async () => {
  const one = await atFiles();
  expect(asked(one, 'files.sent')).toEqual({ session });
  expect(asked(one, 'files.list')).toEqual({ session });
  const rows = [...one.page.querySelectorAll<HTMLElement>('[data-path]')];
  expect(rows.map(({ dataset }) => dataset['path'])).toEqual([
    'f1',
    'f2',
    'src',
    'a.txt',
    'huge.iso',
  ]);
  expect(row(one, 'f1').textContent).toBe('report.md What I found 9 bytes');
  expect(one.text()).toContain('latest  A link, which is not followed');
  const kinds = [...one.page.querySelectorAll('.lis li')].map((each) => fileIconIn(each));
  expect(kinds).toEqual(['md', 'plain', 'folder', 'txt', 'plain', 'archive']);
  // Only a folder leads further.
  const further = rows.filter((each) => each.lastElementChild?.matches('.icon-chevron') === true);
  expect(further).toEqual([row(one, 'src')]);
});

test('nothing was sent yet, and an empty folder', async () => {
  const one = await atFiles([]);
  expect(one.text()).toContain('Nothing yet. What the agent makes for you lands here.');
  await press(one, 'src');
  expect(document.activeElement).toBe(row(one, '..'));
  await answers(one, 'files.list', { files: [] });
  expect(one.text()).toContain('This folder is empty.');
});

test('into a folder and up again, to the row it came from', async () => {
  const one = await atFiles();
  await press(one, 'src');
  expect(asked(one, 'files.list')).toEqual({ session, path: 'src' });
  await answers(one, 'files.list', { files: [{ name: 'b.ts', type: 'file', size: 2 }], cut: true });
  expect(one.text()).toContain('There is more in this folder than the 1 shown here.');
  expect(row(one, 'src/b.ts').textContent).toContain('b.ts');
  expect([row(one, '..'), row(one, 'src/b.ts')].map((each) => fileIconIn(each))).toEqual([
    'open',
    'ts',
  ]);
  await press(one, '..');
  await answers(one, 'files.list', { files: top });
  expect(document.activeElement).toBe(row(one, 'src'));
});

test('Markdown is formatted, and its source is a press away', async () => {
  const one = await atFiles();
  await press(one, 'f1');
  expect(asked(one, 'files.read')).toEqual({ box, path: report.path, from: 0 });
  expect(one.seam.line.last('files.read').to).toBe(box);
  expect(document.activeElement?.textContent).toContain('report.md');
  await answers(one, 'files.read', part('# Totals\n'));
  expect(one.details()?.querySelector('.ag h3')?.textContent).toBe('Totals');
  expect(one.text()).toContain('What I found');
  expect(one.text()).not.toContain('It was changed');
  one.click('Show the source');
  expect(lines(one)).toBe('# Totals\n');
  one.click('All files');
  expect(document.activeElement).toBe(row(one, 'f1'));
});

test('one that was changed since it was given is shown as it is now, and says so', async () => {
  const one = await atFiles();
  await press(one, 'f1');
  await answers(one, 'files.read', part('# Newer', 7, 'v2'));
  expect(one.details()?.querySelector('.ag h3')?.textContent).toBe('Newer');
  expect(one.text()).toContain('It was changed since it was given to you. This is how it is now.');
});

test('one from before boxes had a shared folder is no longer there, and is not asked for', async () => {
  const one = await atFiles([{ id: 'f1', name: 'old.md', size: 9, time: 5 }]);
  await press(one, 'f1');
  expect(one.text()).toContain('This file is no longer there.');
  expect(one.seam.line.asked('files.read')).toEqual([]);
});

test('a page in a file is only its text, and Download gives the file itself', async () => {
  const text = '<img src="https://example.invalid/a" onerror="alert(1)">';
  const one = await atFiles([{ ...report, name: 'page.svg' }]);
  await press(one, 'f1');
  await answers(one, 'files.read', part(text));
  expect(lines(one)).toBe(text);
  expect(one.details()?.querySelector('img')).toBeNull();
  const make = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:made');
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue();
  one.click('Download');
  await one.settled();
  await answers(one, 'files.read', part(text));
  await vi.waitFor(() => {
    expect(click.mock.contexts).toMatchObject([{ download: 'page.svg', href: 'blob:made' }]);
  });
  const [[blob] = []] = make.mock.calls;
  expect(blob).toMatchObject({ type: 'application/octet-stream', size: text.length });
});

test('a long file comes a part at a time, and says how much is here', async () => {
  const one = await atFiles();
  await press(one, 'a.txt');
  expect(asked(one, 'files.read')).toEqual({ session, path: 'a.txt', from: 0 });
  await answers(one, 'files.read', part('one ', 7));
  expect(one.text()).toContain('The first 4 bytes of 7 bytes.');
  one.click('Show more');
  expect(asked(one, 'files.read')).toEqual({ session, path: 'a.txt', from: 4 });
  await answers(one, 'files.read', part('two', 7));
  expect(lines(one)).toBe('one two');
  expect(one.text()).not.toContain('The first');
});

test('Download gets all of a long file, and shows no more of it than before', async () => {
  const one = await atFiles();
  await press(one, 'a.txt');
  await answers(one, 'files.read', part('one ', 7));
  const make = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:made');
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue();
  one.click('Download');
  expect(asked(one, 'files.read')).toEqual({ session, path: 'a.txt', from: 4 });
  await answers(one, 'files.read', part('two', 7));
  expect(make.mock.calls[0]?.[0]).toMatchObject({ size: 7 });
  expect(lines(one)).toBe('one ');
  expect(one.text()).toContain('The first 4 bytes of 7 bytes.');
  // Once more it is all here.
  const before = one.seam.line.asked('files.read').length;
  one.click('Download');
  await one.settled();
  expect(click).toHaveBeenCalledTimes(2);
  expect(one.seam.line.asked('files.read')).toHaveLength(before);
});

test('a picture is shown once all of it is here', async () => {
  const make = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:made');
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
  const one = await atFiles([{ ...report, name: 'chart.png' }]);
  await press(one, 'f1');
  await answers(one, 'files.read', part('\u0089PNG\r\n\u001A\n', 10));
  expect(one.details()?.querySelector('img')).toBeNull();
  await answers(one, 'files.read', part('ab', 10));
  expect(one.details()?.querySelector('img')?.getAttribute('src')).toBe('blob:made');
  expect(make.mock.calls).toMatchObject([[{ type: 'image/png', size: 10 }]]);
});

test('Download of a file that has changed gives the newest, and says that what is shown is older', async () => {
  const one = await atFiles();
  await press(one, 'a.txt');
  await answers(one, 'files.read', part('one ', 7));
  const make = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:made');
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue();
  one.click('Download');
  await answers(one, 'files.read', part('new', 9, 'v2'));
  await answers(one, 'files.read', part('all of it', 9, 'v2'));
  expect(make.mock.calls[0]?.[0]).toMatchObject({ size: 9 });
  expect(lines(one)).toBe('one ');
  expect(one.text()).toContain('This file has changed since you opened it.');
});

test('a file that changes while it is read stays, and the newest is a press away', async () => {
  const one = await atFiles();
  await press(one, 'a.txt');
  await answers(one, 'files.read', part('old'));
  one.goesOn({ turn: { id: 't2', openedBy: 'message', ended: 9, how: 'finished' } });
  await one.settled();
  // Only whether it is still the same.
  expect(asked(one, 'files.read')).toMatchObject({ from: 3 });
  await answers(one, 'files.read', part('', 3, 'v2'));
  expect(lines(one)).toBe('old');
  one.click('Show the newest');
  await answers(one, 'files.read', part('new', 3, 'v2'));
  expect(lines(one)).toBe('new');
  expect(one.text()).not.toContain('has changed since');
});

test('what cannot be shown says so, and a file that is too large is not asked for', async () => {
  const one = await atFiles();
  await press(one, 'f2');
  await answers(one, 'files.read', part('a\0b'));
  expect(one.text()).toContain('This kind of file is not shown here. Download it to open it.');
  one.click('All files');
  const before = one.seam.line.asked('files.read').length;
  await press(one, 'huge.iso');
  expect(one.text()).toContain('This file has 30 MB, and Flux shows at most 20 MB.');
  expect(one.seam.line.asked('files.read')).toHaveLength(before);
});

test('a large one that was sent is not asked for either, as a picture is read whole at once', async () => {
  const one = await atFiles([{ ...report, name: 'chart.png', size: 110 * 1_048_576 }]);
  await press(one, 'f1');
  expect(one.text()).toContain('This file has 110 MB, and Flux shows at most 20 MB.');
  expect(one.seam.line.asked('files.read')).toEqual([]);
});

test.each([
  ['f1', 'This file is no longer there.'],
  ['a.txt', 'This file is no longer there, or may not be shown.'],
])('%s, gone between the list and the tap, says so', async (path, words) => {
  const one = await atFiles();
  await press(one, path);
  await refuses(one, 'files.read', 'not_found');
  expect(one.text()).toContain(words);
});

test.each([
  ['no_folder', 'The folder of this session is not on its box'],
  ['away', 'Its box is asleep or cannot be reached.'],
  ['unsupported', 'Flux on its box is too old to show this.'],
])('%s: the folder cannot be shown, and what was sent can', async (code, words) => {
  const one = detailsPage({}, { isPhone: true });
  one.click('Files');
  await answers(one, 'files.sent', { files: [report] });
  await refuses(one, 'files.list', code);
  expect(one.text()).toContain(words);
  expect(row(one, 'f1').textContent).toContain('report.md');
});

test('a file that comes while the chat is open is in the list at once', async () => {
  const one = await atFiles([]);
  one.box(() => {
    one.seam.line.page([], 1);
  });
  await one.settled();
  const before = one.seam.line.asked('files.sent').length;
  one.box(() => {
    const place = { path: 'report.md', version: 'v1' };
    const body = { id: 'f1', turn: 't1', name: 'report.md', size: 9, note: null, ...place };
    one.seam.line.entries(made({ seq: 2, kind: 'msg.file', body }));
  });
  await one.settled();
  expect(one.seam.line.asked('files.sent').length).toBe(before + 1);
});

test('where there is room the file is beside the lists', async () => {
  const one = await atFiles(undefined, { isPhone: false, isRoomy: true });
  one.box(() => {
    one.parts.panel.change({ isBig: true });
  });
  await press(one, 'a.txt');
  await answers(one, 'files.read', part('here'));
  expect(lines(one)).toBe('here');
  expect(row(one, 'a.txt').getAttribute('aria-current')).toBe('true');
  expect(one.text()).not.toContain('All files');
});

test('the shared folder of the box opens at a press, and its files are not those of the session', async () => {
  const one = await atFiles();
  expect(one.seam.line.asked('files.list')).toHaveLength(1);
  one.click('Shared filesAll that the agents of this box made for you');
  await one.settled();
  expect(asked(one, 'files.list')).toEqual({ box: here });
  await answers(one, 'files.list', { files: [...top, { name: 'july', type: 'folder' }] });
  await press(one, '//july');
  expect(asked(one, 'files.list')).toEqual({ box: here, path: 'july' });
  await answers(one, 'files.list', { files: [{ name: 'a.txt', type: 'file', size: 5 }] });
  await press(one, '//july/a.txt');
  expect(asked(one, 'files.read')).toEqual({ box: here, path: 'july/a.txt', from: 0 });
  await answers(one, 'files.read', part('here\n'));
  expect(lines(one)).toBe('here\n');
  expect(one.button('Download')).not.toBeNull();
  one.click('All files');
  expect(document.activeElement).toBe(row(one, '//july/a.txt'));
  await press(one, '..');
  await answers(one, 'files.list', { files: [{ name: 'july', type: 'folder' }] });
  expect(document.activeElement).toBe(row(one, '//july'));
});

test('a shared file that is too large to show can be downloaded', async () => {
  const huge = { ...report, name: 'film.mov', size: 110 * 1_048_576 };
  const one = await atFiles([huge]);
  await press(one, 'f1');
  expect(one.text()).toContain('Flux shows at most 20 MB. It can be downloaded.');
  expect(one.seam.line.asked('files.read')).toEqual([]);
  one.click('Download');
  await one.settled();
  expect(asked(one, 'files.read')).toEqual({ box, path: report.path, from: 0 });
});

test('a box from before there were shared folders says that it is too old', async () => {
  const one = await atFiles();
  one.click('Shared filesAll that the agents of this box made for you');
  await one.settled();
  await refuses(one, 'files.list', 'bad_request');
  expect(one.text()).toContain('Flux on its box is too old to show this.');
});

test('a picture that has grown too large since it was given is not read whole', async () => {
  const one = await atFiles([{ ...report, name: 'chart.png' }]);
  await press(one, 'f1');
  const huge = part('\u0089PNG\r\n\u001A\n', 110 * 1_048_576);
  await answers(one, 'files.read', huge);
  expect(one.text()).toContain('Flux shows at most 20 MB. It can be downloaded.');
  expect(one.seam.line.asked('files.read')).toHaveLength(1);
});
