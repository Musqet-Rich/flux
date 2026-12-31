// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';

import { result } from '../../test/hand-line.ts';
import { idOf, madeRow } from '../../test/made-row.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { losses } from './losses.ts';

const open = idOf('one');
const begin = (): OpenPage => openPage([madeRow('one')], { open });
const lossesOf = ({ parts }: OpenPage): string[] => losses.of(parts, document);
const field = (parent: Element | null, isKept: boolean): void => {
  const place = document.createElement('div');
  place.toggleAttribute('data-kept', isKept);
  const input = document.createElement('input');
  input.type = 'text';
  input.value = 'ls';
  place.append(input);
  parent?.append(place);
};

afterEach(() => {
  document.body.replaceChildren();
});

test('what goes on to the next page is no loss', () => {
  const one = begin();
  one.box(() => {
    one.parts.drafts.of(open).set('Half');
    one.parts.fresh.draft.set('Half');
    one.parts.fresh.folder.set('/data');
  });
  expect(lossesOf(one)).toEqual([]);
});

test('all that is written is one in a browser that keeps nothing, if there is any', () => {
  const one = begin();
  one.served.isKeeping = false;
  expect(lossesOf(one)).toEqual([]);
  one.parts.drafts.of(open).set('Half');
  expect(lossesOf(one)).toEqual(['all that you have written']);
});

test('a new session that is being started is one', () => {
  const one = begin();
  const sent = { is: 'sent', id: 'c1', box: 'box', state: 'accepted', isWithdrawn: false } as const;
  vi.spyOn(one.parts.fresh.starting, 'now').mockReturnValue(sent);
  expect(lossesOf(one)).toEqual(['what is still on its way to your box']);
});

test('each thing that cannot go on is named', () => {
  const one = begin();
  one.box(() => {
    one.parts.attached.add('', [new File(['a'], 'a.txt')]);
    one.parts.fresh.repo.set({ is: 'address', text: 'https://me:word@example.com/team/web' });
    one.parts.edits.begin(open, {
      id: 'm1',
      from: 'operator',
      mode: 'queue',
      status: 'waiting',
      message: { text: 'First' },
    });
    one.parts.actions.send(open, 'Hello', 'queue');
  });
  expect(lossesOf(one)).toEqual([
    'the files that you added',
    'the repo that you chose for a new session',
    'your change of a message that waits',
    'what is still on its way to your box',
  ]);
});

test('a message that was not sent is one, for as long as it is there to be written again', () => {
  const one = begin();
  one.box(() => {
    one.parts.actions.send(open, 'Hello', 'queue');
  });
  const sent = one.seam.line.last('command.send');
  const { id } = sent.params as { id: string };
  one.box(() => {
    one.seam.line.answer(sent, {});
    one.seam.line.entries(result(300, { id, state: 'refused', code: 'expired' }));
  });
  expect(lossesOf(one)).toEqual(['a message that was not sent']);
  one.box(() => {
    one.parts.actions.dismiss(id);
  });
  expect(lossesOf(one)).toEqual([]);
});

test('and what is typed in a field of the page, but for one that is kept', () => {
  const one = begin();
  const page = one.page.querySelector('.page');
  field(page, true);
  expect(lossesOf(one)).toEqual([]);
  field(page, false);
  expect(lossesOf(one)).toEqual(['what you typed in a field on this page']);
});
