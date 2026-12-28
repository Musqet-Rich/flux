// @vitest-environment happy-dom
import { expect, test } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { idOf, madeRow } from '../../test/made-row.ts';

const open = idOf('one');

// Three messages that were not sent, or that are still on their way.
const start = (options: { isTouch?: boolean; isRefused?: boolean } = {}): OpenPage => {
  const { isTouch = false, isRefused = true } = options;
  const one = openPage([madeRow('one'), madeRow('two')], { open, isTouch });
  for (const text of ['First', 'Second', 'Third']) {
    one.box(() => {
      one.parts.actions.send(open, text, 'steer');
      if (isRefused) one.seam.line.refuse(one.seam.line.last('command.send'), 'not_allowed');
    });
  }
  return one;
};

// As with the keyboard: the button has the focus, and is pressed.
const press = (one: OpenPage, name: string, at: number): void => {
  const buttons = [...one.page.querySelectorAll('button')];
  const button = buttons.filter(({ textContent }) => textContent === name)[at];
  button?.focus();
  one.box(() => {
    button?.click();
  });
};
const focused = (): string => document.activeElement?.textContent ?? '';

test('after a message is dismissed the next one has the focus, and in the end the message box', () => {
  const one = start();
  press(one, 'Dismiss', 1);
  expect(focused()).toMatch(/^Third/u);
  // The message itself: a second press of Enter does nothing to it.
  expect(document.activeElement?.tagName).toBe('DIV');
  press(one, 'Dismiss', 1);
  expect(document.activeElement).toBe(one.page.querySelector('textarea'));
});

test('one that is being withdrawn keeps the focus itself', () => {
  const one = start({ isRefused: false });
  press(one, 'Withdraw', 0);
  expect(focused()).toBe('FirstBeing withdrawn');
});

test('to edit a message is to go on in the message box, also with a finger', () => {
  for (const isTouch of [false, true]) {
    const one = start({ isTouch });
    press(one, 'Edit and send again', 0);
    expect(document.activeElement).toBe(one.page.querySelector('textarea'));
  }
});

test('with a finger the keyboard does not come up when the last one goes', () => {
  const one = start({ isTouch: true });
  press(one, 'Dismiss', 2);
  expect(document.activeElement).toBe(one.page.querySelector('.msgs'));
});

test('above the list it goes to the next one, and then to the list', () => {
  const one = start();
  one.box(() => {
    one.parts.navigation.open(idOf('two'));
  });
  press(one, 'Dismiss', 0);
  expect(focused()).toContain('Second');
  press(one, 'Dismiss', 0);
  press(one, 'Dismiss', 0);
  expect(document.activeElement).toBe(one.page.querySelector('nav h2'));
});

test('a button that is still there keeps the focus while another message goes', () => {
  const one = start();
  const button = one.button('Dismiss');
  button.focus();
  const [, second] = one.seam.line
    .asked('command.send')
    .map(({ params }) => (params as { id: string }).id);
  one.box(() => {
    one.parts.actions.dismiss(String(second));
  });
  expect(one.page.textContent).not.toContain('Second');
  expect(document.activeElement).toBe(button);
});
