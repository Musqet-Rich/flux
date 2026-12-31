// @vitest-environment happy-dom
import type { ReactElement } from 'react';
import { act, useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { mount } from '../../test/mount.ts';
import { FocusKeeper } from './FocusKeeper.tsx';

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const working = madeState({ run: 'working' });

const goes = (one: OpenPage, name: string): void => {
  one.box(() => {
    one.seam.line.live('session', madeRow(name, { state: working }));
  });
};
const focused = (): string => document.activeElement?.textContent ?? '';

test('when a row goes to another group the next takes the focus, and in the end the title', () => {
  const rows = ['a', 'b', 'c'].map((name) => madeRow(name));
  const one = openPage(rows);
  one.page.querySelectorAll<HTMLElement>('.main')[1]?.focus();
  expect(focused()).toMatch(/^b/u);
  goes(one, 'b');
  expect(focused()).toMatch(/^c/u);
  goes(one, 'c');
  expect(focused()).toMatch(/^a/u);
  goes(one, 'a');
  expect(focused()).toBe('Needs you 0');
});

test('a row that goes without the focus takes nothing from the message box', () => {
  const one = openPage([madeRow('a'), madeRow('b')], { open: idOf('b') });
  one.page.querySelector('textarea')?.focus();
  goes(one, 'a');
  expect(document.activeElement).toBe(one.page.querySelector('textarea'));
});

test('the row with the focus keeps it when another goes', () => {
  const one = openPage([madeRow('a'), madeRow('b')]);
  one.page.querySelector<HTMLElement>('.main')?.focus();
  goes(one, 'b');
  expect(focused()).toMatch(/^a/u);
});

const Beside = (): ReactElement => {
  const [isThere, setIsThere] = useState(true);
  const gone = (): void => {
    setIsThere(false);
  };
  return (
    <>
      <FocusKeeper>
        <h2 tabIndex={-1}>Title</h2>
      </FocusKeeper>
      {isThere ? (
        <button type="button" onClick={gone}>
          Go
        </button>
      ) : null}
    </>
  );
};

test('what had the focus outside the list and goes does not send it to the list', () => {
  const button = mount(<Beside />).querySelector('button');
  button?.focus();
  act(() => {
    button?.click();
  });
  expect(button?.isConnected).toBe(false);
  expect(document.activeElement).toBe(document.body);
});

const touch = (one: OpenPage, type: string, x: number): void => {
  const point = { clientX: x, clientY: 300 };
  const touches = { length: 1, item: () => point };
  const event = Object.assign(new Event(type, { bubbles: true }), {
    touches,
    changedTouches: touches,
  });
  act(() => {
    one.page.querySelector('.page')?.dispatchEvent(event);
  });
};
const swipe = (one: OpenPage, from: number, to: number): void => {
  touch(one, 'touchstart', from);
  touch(one, 'touchend', to);
};

test('on a phone a swipe goes to the chat and back, with the focus, but not over a menu', () => {
  const one = openPage([madeRow('a')], { open: idOf('a'), isPhone: true });
  const { navigation } = one.parts;
  swipe(one, 100, 300);
  expect(navigation.now().isChat).toBe(false);
  expect(document.activeElement?.getAttribute('aria-current')).toBe('true');
  swipe(one, 300, 100);
  expect(navigation.now().isChat).toBe(true);
  expect(document.activeElement?.matches('[data-focus="chat"]')).toBe(true);
  const asked = vi.spyOn(document, 'querySelector').mockReturnValue(one.page);
  swipe(one, 100, 300);
  expect(asked).toHaveBeenCalledWith(':popover-open');
  expect(navigation.now().isChat).toBe(true);
  asked.mockRestore();
});
