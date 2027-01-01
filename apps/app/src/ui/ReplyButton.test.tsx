// @vitest-environment happy-dom
import { act } from 'react';
import { expect, test } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { box } from '../../test/hand-line.ts';
import { madeValue } from '../../test/made-value.ts';
import { idOf } from '../../test/made-row.ts';
import { openChat } from '../../test/open-chat.ts';

const log = `${box}.run1`;
const said = (from: string, more: object = {}): [string, object] => [
  'msg.user',
  { id: `message-${from.slice(0, 4)}`, turn: 't1', from, text: `from ${from}`, ...more },
];
const answer: [string, object] = ['msg.agent', { turn: 't1', text: 'Run `ls`' }];

const knows = (one: OpenPage, features: string[], seq = 300): void => {
  const info = { name: 'Workshop', version: '3.0.1', features, addresses: null, relays: null };
  one.box(() => {
    one.seam.line.entries(madeValue(seq, 'box.info', info));
  });
};
const buttons = ({ page }: OpenPage): HTMLElement[] => [
  ...page.querySelectorAll<HTMLElement>('.does [aria-label="Reply"]'),
];

test('Reply is below each message that can be answered, if the box knows of answers', () => {
  const ended: [string, object] = ['turn.ended', { turn: 't1', how: 'cut', read: [] }];
  const lead = `session:${idOf('two')}`;
  const one = openChat({}, [said('operator'), answer, said(lead), said('flux'), ended]);
  expect(buttons(one)).toHaveLength(0);
  knows(one, ['reply']);
  expect(buttons(one)).toHaveLength(3);
  // It was put back to an earlier version.
  knows(one, [], 301);
  expect(buttons(one)).toHaveLength(0);
});

test('copying is at the edge of the message: at the right one of the operator, else at the left', () => {
  const one = openChat({}, [said('operator'), answer]);
  knows(one, ['reply']);
  const rows = [...one.page.querySelectorAll('.does')].map((row) =>
    [...row.querySelectorAll('button')].map((each) => each.getAttribute('aria-label')),
  );
  expect(rows).toEqual([
    ['Reply', 'Copy message'],
    ['Copy message', 'Reply'],
  ]);
});

test('a box that sleeps is asked for an answer too', () => {
  const one = openChat({}, [answer]);
  knows(one, ['reply']);
  one.box(() => {
    one.seam.line.live('boxes', { boxes: [{ box, awake: false }] });
  });
  expect(buttons(one)).toHaveLength(1);
});

test('Reply puts the message in the box and goes on in the field, and another takes its place', () => {
  const one = openChat({}, [said('operator'), answer]);
  knows(one, ['reply']);
  const press = (at: number): void => {
    act(() => {
      buttons(one)[at]?.click();
    });
  };
  const chip = (): string | null | undefined => one.page.querySelector('.comp .reply')?.textContent;
  press(0);
  expect(chip()).toBe('In reply to your own message: from operator');
  expect(document.activeElement).toBe(one.page.querySelector('.comp textarea'));
  press(1);
  expect(chip()).toBe('In reply to the agent: Run `ls`');
  one.box(() => {
    one.parts.drafts.of(idOf('one')).set('Why?');
  });
  one.click('Send');
  expect(one.seam.line.last('command.send').params).toMatchObject({
    needs: ['reply'],
    args: { message: { text: 'Why?', reply: { entry: { log, seq: 2 } } } },
  });
});

test('a message that is nothing but files has a row for it', () => {
  const attachments = [{ id: 'paper-paper-paper-paper-1', name: 'a.txt', size: 1 }];
  const one = openChat({}, [said('operator', { text: '', attachments })]);
  expect(one.page.querySelector('.does')).toBeNull();
  knows(one, ['reply']);
  expect(one.page.querySelector('.does')?.querySelectorAll('button')).toHaveLength(1);
});

test('it is no stop of its own for Tab, and the arrows come to it', async () => {
  const one = openChat({}, [answer]);
  knows(one, ['reply']);
  await one.settled();
  const stops = [...one.page.querySelectorAll<HTMLElement>('.item button, .item code')];
  expect(stops.map(({ tabIndex }) => tabIndex)).toEqual([0, -1, -1]);
  const copy = one.page.querySelector<HTMLElement>('[aria-label="Copy message"]');
  act(() => {
    copy?.focus();
    copy?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); // secrets-allow: a key of the keyboard
  });
  expect(document.activeElement).toBe(buttons(one)[0]);
});
