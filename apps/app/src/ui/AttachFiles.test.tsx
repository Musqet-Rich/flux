// @vitest-environment happy-dom
import { attachmentLimits } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { fileIconIn } from '../../test/file-icon-in.ts';
import type { Held } from '../../test/hand-files.ts';
import { chooseFiles, giveFiles, textFile } from '../../test/hand-files.ts';
import { madeInfo } from '../../test/made-offers.ts';
import { idOf, madeRow } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';
import { newScreen, second } from '../../test/new-screen.ts';
import { openChat } from '../../test/open-chat.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';

const open = (features?: string[]): OpenPage =>
  openPage([madeRow('one'), madeRow('far', { owner: second })], {
    open: idOf('one'),
    ...(features && { features }),
  });
const names = ({ page }: OpenPage): (string | null)[] =>
  [...page.querySelectorAll('.chips bdi')].map(({ textContent }) => textContent);
const said = ({ page }: OpenPage): string | null | undefined =>
  page.querySelector('.cbox output')?.textContent;
const sent = ({ seam }: OpenPage): unknown[] =>
  seam.line.asked('command.send').map(({ params }) => params);
const photo = (name: string): File => new File(['ftypheic'], name, { type: 'image/heic' });

test('files are chosen, pasted and dropped, and each can be taken out', async () => {
  const one = open();
  await chooseFiles(one, [textFile('a.txt'), textFile('b.txt')]);
  await expect(giveFiles(one, 'paste', [textFile('c.png')])).resolves.toBe(true);
  await expect(giveFiles(one, 'dragover', [])).resolves.toBe(true);
  expect(one.page.querySelector('.cbox.drop')).not.toBeNull();
  await expect(giveFiles(one, 'drop', [textFile('d.txt')])).resolves.toBe(true);
  expect(one.page.querySelector('.cbox.drop')).toBeNull();
  expect(names(one)).toEqual(['a.txt', 'b.txt', 'c.png', 'd.txt']);
  const chips = [...one.page.querySelectorAll('.chips li')];
  expect(chips.map((each) => fileIconIn(each))).toEqual(['txt', 'txt', 'png', 'txt']);
  one.click('Remove b.txt');
  expect(names(one)).toEqual(['a.txt', 'c.png', 'd.txt']);
});

test('words that come with a picture of themselves are pasted as words', async () => {
  const one = open();
  const types = ['text/plain', 'Files'];
  await expect(giveFiles(one, 'paste', [textFile('a.png')], types)).resolves.toBe(false);
  await expect(giveFiles(one, 'drop', [], ['text/plain'])).resolves.toBe(false);
  expect(names(one)).toEqual([]);
});

test('the attach button opens what the device has', () => {
  const one = open();
  const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockReturnValue();
  one.click('Attach files');
  expect(click).toHaveBeenCalledTimes(1);
  click.mockRestore();
});

test('a message goes with its files alone, and shows them at once as on their way', async () => {
  const one = open();
  await chooseFiles(one, [textFile('a.txt')]);
  one.click('Send');
  expect(sent(one)).toMatchObject([
    { args: { message: { text: '', attachments: [{ name: 'a.txt', size: 3 }] } } },
  ]);
  expect(names(one)).toEqual([]);
  const shown = one.page.querySelector('.waits');
  expect(shown?.querySelector('.file')?.textContent).toContain('a.txt 3 bytes0% sent');
  expect(shown?.querySelector('.me')).toBeNull();
});

test('of a picture that moves it says that nothing was taken out of it', async () => {
  const one = open();
  const start = 'RIFF1234WEBPVP8X1234\u0002';
  const moving = (name: string): File => new File([start], name, { type: 'image/webp' });
  await chooseFiles(one, [moving('a.webp')]);
  expect(said(one)).toMatch(/^So that “a\.webp” can move, it goes as the file it is.*the place/u);
  await chooseFiles(one, [moving('b.webp'), photo('c.heic')]);
  expect(said(one)).toMatch(/^This browser cannot read “c\.heic”.*So that 2 of these pictures/u);
});

test('of a picture that this browser cannot read it says that nothing was taken out of it', async () => {
  const one = open();
  await chooseFiles(one, [photo('a.heic')]);
  expect(said(one)).toMatch(/^This browser cannot read “a\.heic”.*into it, such as the place\.$/u);
  await chooseFiles(one, [photo('b.heic')]);
  expect(said(one)).toContain('2 of these pictures');
  one.click('Send');
  expect(sent(one)).toHaveLength(1);
});

const png = (name: string): File => new File(['made up'], name, { type: 'image/png' });
const shows = async (agent: string, pictures: boolean | undefined): Promise<OpenPage> => {
  const one = openPage([madeRow('one', { agent })], { open: idOf('one') });
  one.box(() => {
    const its = { id: agent, models: [], ...(pictures !== undefined && { pictures }) };
    one.seam.line.entries(madeValue(9, 'box.info', madeInfo('Harbour', [its])));
  });
  await chooseFiles(one, [textFile('a.txt')]);
  return one;
};

test('before a picture goes it says so if the agent is not shown any', async () => {
  const one = await shows('pi', false);
  expect(said(one)).toBe('');
  await chooseFiles(one, [png('b.png')]);
  // This browser cannot read it either, and says that as well.
  expect(said(one)).toMatch(
    /^Pi is not shown pictures\. It gets them as files\. This browser cannot read “b\.png”/u,
  );
});

test.each([true, undefined])('it says nothing of that if the box says %s', async (pictures) => {
  const one = await shows('pi', pictures);
  await chooseFiles(one, [png('b.png')]);
  expect(said(one)).not.toContain('is not shown');
});

test('past a limit it says so before anything is sent, and all that is written stays', async () => {
  const one = open();
  const count = attachmentLimits.files + 1;
  await chooseFiles(
    one,
    Array.from({ length: count }, (_, at) => textFile(`${String(at)}.txt`)),
  );
  one.click('Send');
  expect(sent(one)).toEqual([]);
  expect(said(one)).toContain('A message can have 20 files');
  expect(one.button('Send').getAttribute('aria-disabled')).toBe('true');
  one.click('Remove 0.txt');
  expect(said(one)).toBe('');
  one.click('Send');
  expect(sent(one)).toHaveLength(1);
});

test('for an old box the button says why it does nothing', async () => {
  const old = open([]);
  expect(old.button('Attach files').getAttribute('aria-disabled')).toBe('true');
  expect(said(old)).toBe('');
  old.click('Attach files');
  expect(said(old)).toBe('Your box is too old to take files. Update Flux on it.');
  await expect(giveFiles(old, 'drop', [textFile('a.txt')])).resolves.toBe(true);
  expect(names(old)).toEqual([]);
});

test('for a session on another box the button says that it cannot be done', () => {
  const far = open();
  far.box(() => {
    far.parts.navigation.open(idOf('far'));
  });
  far.click('Attach files');
  expect(said(far)).toContain('this is another one');
});

test('a session can begin with nothing but a file, which stays until there is one', async () => {
  const one = newScreen();
  await chooseFiles(one, [textFile('plan.txt')]);
  one.click('Start');
  const [asked] = one.opens();
  expect(asked?.args).toMatchObject({
    title: 'plan.txt',
    message: { text: '', attachments: [{ name: 'plan.txt' }] },
  });
  expect(names(one)).toEqual(['plan.txt']);
  // Not while it is on its way.
  one.click('Remove plan.txt');
  expect(names(one)).toEqual(['plan.txt']);
  one.begins(String(asked?.id), 'new');
  expect(names(one)).toEqual([]);
  one.box(() => {
    one.parts.navigation.openNew();
  });
  expect(names(one)).toEqual([]);
});

test('an answer that the agent offers leaves the files where they are', async () => {
  const one = openChat({}, [['choices', { turn: 't1', options: ['Yes'] }]]);
  await chooseFiles(one, [textFile('a.txt')]);
  one.click('Yes');
  expect(sent(one)).toMatchObject([{ args: { message: { text: 'Yes' } } }]);
  expect(JSON.stringify(sent(one))).not.toContain('a.txt');
  expect(names(one)).toEqual(['a.txt']);
});

test('files that are dropped on a window over the page are not taken, nor opened by the browser', async () => {
  const one = open();
  const held: Held = {};
  await expect(giveFiles(one, 'dragover', [], ['Files'], held)).resolves.toBe(true);
  expect(held.dropEffect).toBe('copy');
  one.box(() => {
    one.parts.navigation.openSettings();
  });
  await expect(giveFiles(one, 'dragover', [], ['Files'], held)).resolves.toBe(true);
  expect(held.dropEffect).toBe('none');
  await expect(giveFiles(one, 'drop', [textFile('a.txt')])).resolves.toBe(true);
  expect(names(one)).toEqual([]);
  expect(one.page.querySelector('.cbox.drop')).toBeNull();
});
