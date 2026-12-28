// @vitest-environment happy-dom
import { act } from 'react';
import { expect, test } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { idOf, madeRow } from '../../test/made-row.ts';

const rows = [madeRow('one'), madeRow('two')];

const boxOf = ({ page }: OpenPage): HTMLTextAreaElement => {
  const found = page.querySelector('textarea');
  if (found === null) throw new Error('there is no message box');
  return found;
};

// As a browser does it: past what React puts on the field itself.
const type = (one: OpenPage, text: string): void => {
  const field = boxOf(one);
  const value = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  act(() => {
    value?.set?.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const press = (one: OpenPage, more: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    key: 'Enter',
    bubbles: true,
    cancelable: true,
    ...more,
  });
  act(() => {
    boxOf(one).dispatchEvent(event);
  });
  return event;
};

const sent = ({ seam }: OpenPage): unknown[] =>
  seam.line.asked('command.send').map(({ params }) => params);

test('Enter sends what is written, empties the box and leaves the focus in it', () => {
  const one = openPage(rows, { open: idOf('one') });
  type(one, 'Hello');
  expect(press(one, { shiftKey: true }).defaultPrevented).toBe(false);
  expect(sent(one)).toEqual([]);
  expect(press(one).defaultPrevented).toBe(true);
  expect(sent(one)).toMatchObject([
    { to: idOf('one'), name: 'session.send', args: { message: { text: 'Hello' }, mode: 'steer' } },
  ]);
  expect(boxOf(one).value).toBe('');
  expect(document.activeElement).toBe(boxOf(one));
  // Nothing written, nothing sent.
  press(one);
  one.click('Send');
  expect(sent(one)).toHaveLength(1);
});

test('with a finger Enter is a new line, and the button sends', () => {
  const one = openPage(rows, { open: idOf('one'), isTouch: true });
  type(one, 'Hello');
  expect(press(one).defaultPrevented).toBe(false);
  expect(sent(one)).toEqual([]);
  one.click('Send');
  expect(sent(one)).toHaveLength(1);
});

test('each session has the box as it was left', () => {
  const one = openPage(rows, { open: idOf('one') });
  type(one, 'half a thought');
  const go = (name: string): void => {
    act(() => {
      one.parts.navigation.open(idOf(name));
    });
  };
  go('two');
  expect(boxOf(one).value).toBe('');
  go('one');
  expect(boxOf(one).value).toBe('half a thought');
});
