// @vitest-environment happy-dom
import { expect, test } from 'vitest';

import { chooseFiles, textFile, until } from '../../test/hand-files.ts';
import { second } from '../../test/new-screen.ts';
import { openChat } from '../../test/open-chat.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';

const waiting = (attachments: object[], owner?: string): OpenPage => {
  const message = { text: 'Look at this', attachments };
  const item = { id: 'm1', from: 'operator', mode: 'queue', status: 'waiting', message };
  return openChat(owner === undefined ? {} : { owner }, [], [item]);
};
const file = { id: 'f1', name: 'a.zip', size: 200 };
const note = ({ page }: OpenPage): string | null | undefined =>
  page.querySelector('.files output')?.textContent;
const says = async (one: OpenPage, does: () => void, words: string): Promise<void> => {
  one.box(does);
  await until(() => {
    expect(note(one)).toBe(words);
  });
};
const last = ({ seam }: OpenPage) => seam.line.last('attachment.put');

test('of a file that another page sends, the box is asked how far it has come', async () => {
  const one = waiting([file]);
  expect(last(one).params).toEqual({ id: 'f1', from: 0, data: '', size: 200 });
  await says(
    one,
    () => {
      one.seam.line.answer(last(one), { has: 86 });
    },
    '43% has come. The rest can only come from the page where it was added. If that is closed, remove this message and send it again.',
  );
  expect(one.page.querySelector('.waits .me')?.textContent).toBe('Look at this');
});

test('nothing is asked of a box that would not know, or of an empty file', () => {
  const all = [waiting([file], second), waiting([{ ...file, size: 0 }])];
  expect(all.map(({ page }) => page.querySelector('.files bdi')?.textContent)).toEqual([
    'a.zip',
    'a.zip',
  ]);
  expect(all.flatMap(({ seam }) => seam.line.asked('attachment.put'))).toEqual([]);
});

test('one that failed on its way says why, and can be sent again', async () => {
  const one = openChat({});
  await chooseFiles(one, [textFile('a.txt')]);
  one.click('Send');
  await until(() => {
    expect(one.seam.line.asked('attachment.put')).toHaveLength(1);
  });
  await says(
    one,
    () => {
      one.seam.line.refuse(last(one), 'bad_request');
    },
    'Not sent: its box did not understand it.',
  );
  one.click('Try again: a.txt');
  await until(() => {
    expect(one.seam.line.asked('attachment.put')).toHaveLength(2);
  });
  await says(
    one,
    () => {
      one.seam.line.answer(last(one), { has: 3 });
    },
    '',
  );
});
