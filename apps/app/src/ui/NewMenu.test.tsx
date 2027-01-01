// @vitest-environment happy-dom
import { act } from 'react';
import { expect, test } from 'vitest';

import { choosers } from '../../test/choosers.ts';
import { madeInfo, madeOffers } from '../../test/made-offers.ts';
import { mount } from '../../test/mount.ts';
import type { NewPage } from '../../test/new-screen.ts';
import { newScreen, second } from '../../test/new-screen.ts';
import { popovers } from '../../test/popovers.ts';
import { watched } from '../connection/watched.ts';
import type { Frame } from './NewMenu.tsx';
import { NewMenu } from './NewMenu.tsx';

const { choose, now } = choosers;

const ready = (options: Parameters<typeof newScreen>[0] = {}): NewPage => {
  const one = newScreen(options);
  one.says(['box.info', madeInfo('Harbour', [madeOffers()])]);
  return one;
};
// The button of this menu, whatever is chosen in it.
const button = ({ page }: NewPage, title: string): HTMLButtonElement => {
  const found = page.querySelector<HTMLButtonElement>(`.quiet[aria-label^="${title}"]`);
  if (found === null) throw new Error(`there is no menu ${title}`);
  return found;
};
const panel = (one: NewPage, title: string): HTMLDialogElement =>
  button(one, title).nextElementSibling as HTMLDialogElement;
const press = (one: NewPage, title: string): void => {
  act(() => {
    button(one, title).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    button(one, title).click();
  });
};
const says = (one: NewPage, title: string): string | null =>
  button(one, title).getAttribute('aria-expanded');
const radio = (one: NewPage, title: string, name: string): HTMLInputElement => {
  const found = [...panel(one, title).querySelectorAll('label')].find(
    (each) => each.querySelector('bdi')?.textContent === name,
  );
  return found?.querySelector('input') as HTMLInputElement;
};
const key = (where: Element, type: string, name: string): void => {
  act(() => {
    where.dispatchEvent(new KeyboardEvent(type, { key: name, bubbles: true }));
  });
};

test('a press opens it at what is chosen, and another one closes it', () => {
  const one = ready();
  expect(button(one, 'Model').getAttribute('aria-haspopup')).toBe('dialog');
  expect(says(one, 'Model')).toBe('false');
  press(one, 'Model');
  expect(popovers.isOpen(panel(one, 'Model'))).toBe(true);
  expect(says(one, 'Model')).toBe('true');
  expect(document.activeElement).toBe(radio(one, 'Model', 'Default: Large'));
  press(one, 'Model');
  expect(popovers.isOpen(panel(one, 'Model'))).toBe(false);
  expect(says(one, 'Model')).toBe('false');
});

test('a press on its button while it is open does not open it again, as the browser closes it first', () => {
  const one = ready();
  press(one, 'Repo');
  act(() => {
    button(one, 'Repo').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  });
  act(() => {
    panel(one, 'Repo').hidePopover();
  });
  expect(says(one, 'Repo')).toBe('false');
  // A pointer has a count, and a key has none.
  const ends = (detail: number): void => {
    act(() => {
      button(one, 'Repo').dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
    });
  };
  ends(1);
  expect(popovers.isOpen(panel(one, 'Repo'))).toBe(false);
  press(one, 'Repo');
  expect(popovers.isOpen(panel(one, 'Repo'))).toBe(true);
  // Let go elsewhere, and then the keyboard.
  act(() => {
    button(one, 'Repo').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    panel(one, 'Repo').hidePopover();
  });
  ends(0);
  expect(popovers.isOpen(panel(one, 'Repo'))).toBe(true);
});

test.each([
  ['a menu', false],
  ['a sheet', true],
])('%s opens with the focus on its button, or Safari has nothing to give back', (_, isPhone) => {
  const one = ready({ isPhone });
  one.click('New session');
  const at: (string | null | undefined)[] = [];
  const opens = (): void => {
    at.push(document.activeElement?.getAttribute('aria-label'));
  };
  Object.assign(panel(one, 'Model'), { showPopover: opens, showModal: opens });
  press(one, 'Model');
  expect(at).toEqual([button(one, 'Model').getAttribute('aria-label')]);
});

test('a menu goes with its button when the window changes, and one that is closed does not', () => {
  const one = ready();
  const { style } = panel(one, 'Model');
  const moves = (left: number): void => {
    button(one, 'Model').getBoundingClientRect = () => new DOMRect(left, 100, 80, 36);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
  };
  press(one, 'Model');
  moves(300);
  expect(style.left).toBe('300px');
  press(one, 'Model');
  moves(200);
  expect(style.left).toBe('300px');
});

test('a tap on a box chooses it and closes the menu, and the arrow keys only go through them', () => {
  const one = ready();
  one.box(() => {
    one.seam.line.live('boxes', { box: second, awake: true });
  });
  press(one, 'Box');
  const other = radio(one, 'Box', 'Box box-bo');
  // What a browser does at an arrow key.
  key(radio(one, 'Box', 'Harbour'), 'keydown', 'ArrowDown');
  act(() => {
    other.click();
  });
  key(other, 'keyup', 'ArrowDown');
  expect(one.parts.fresh.box.now()).toBe(second);
  expect(popovers.isOpen(panel(one, 'Box'))).toBe(true);
  key(other, 'keydown', 'Enter');
  expect(popovers.isOpen(panel(one, 'Box'))).toBe(false);
  press(one, 'Box');
  choose(one.page, 'Box', 'Harbour');
  expect(popovers.isOpen(panel(one, 'Box'))).toBe(false);
});

test('what has more to fill in stays open, and so does the menu of the model', () => {
  const one = ready();
  press(one, 'Repo');
  one.inFolder('/work/shop');
  expect(popovers.isOpen(panel(one, 'Repo'))).toBe(true);
  choose(one.page, 'Repo', 'No repo');
  expect(popovers.isOpen(panel(one, 'Repo'))).toBe(false);
  press(one, 'Model');
  choose(one.page, 'Model', 'Middle');
  choose(one.page, 'Effort', 'Low');
  expect(popovers.isOpen(panel(one, 'Model'))).toBe(true);
});

test('the keyboard that goes on behind it closes it, and not one that stays in it', () => {
  const one = ready();
  press(one, 'Model');
  const goes = (to: Element): void => {
    act(() => {
      radio(one, 'Model', 'Large').dispatchEvent(
        new FocusEvent('focusout', { bubbles: true, relatedTarget: to }),
      );
    });
  };
  goes(radio(one, 'Model', 'Middle'));
  goes(button(one, 'Model'));
  expect(popovers.isOpen(panel(one, 'Model'))).toBe(true);
  goes(button(one, 'More'));
  expect(popovers.isOpen(panel(one, 'Model'))).toBe(false);
  // Backwards it comes to the button first.
  press(one, 'Model');
  act(() => {
    button(one, 'Model').dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, relatedTarget: button(one, 'Repo') }),
    );
  });
  expect(popovers.isOpen(panel(one, 'Model'))).toBe(false);
});

test('on a phone it is a window over the page, with a button and a tap beside it to close it', () => {
  const one = ready({ isPhone: true });
  one.click('New session');
  press(one, 'Model');
  const sheet = panel(one, 'Model');
  expect(sheet.open).toBe(true);
  expect(popovers.isOpen(sheet)).toBe(false);
  act(() => {
    sheet.querySelector<HTMLElement>('.phone-only')?.click();
  });
  expect(sheet.open).toBe(false);
  expect(says(one, 'Model')).toBe('false');
  press(one, 'Model');
  act(() => {
    sheet.querySelector<HTMLElement>('h4')?.click();
  });
  expect(sheet.open).toBe(true);
  act(() => {
    sheet.click();
  });
  expect(sheet.open).toBe(false);
  expect(says(one, 'Model')).toBe('false');
});

test('what is written and chosen stays, whatever opens and closes', () => {
  const one = ready();
  one.type('Message', 'Mend it');
  one.inFolder('/work/shop');
  choose(one.page, 'Model', 'Middle');
  for (const title of ['Repo', 'Model', 'More', 'Repo']) {
    press(one, title);
    press(one, title);
  }
  expect(one.field('Message').value).toBe('Mend it');
  expect(one.field('Folder').value).toBe('/work/shop');
  expect(now(one.page, 'Model')).toBe('Middle');
  one.click('Start');
  expect(one.opens()[0]?.args).toMatchObject({ model: 'middle', repo: { folder: '/work/shop' } });
  expect([...one.page.querySelectorAll('.quiet:not(:disabled)')]).toEqual([]);
});

test('from a wide window to the width of a phone the menu closes, and what is typed stays', () => {
  const isPhone = watched(false);
  const one = ready({ phone: isPhone });
  one.click('New session');
  one.inFolder('/work/shop');
  press(one, 'Repo');
  expect(says(one, 'Repo')).toBe('true');
  act(() => {
    isPhone.set(true);
  });
  expect(says(one, 'Repo')).toBe('false');
  expect(popovers.isOpen(panel(one, 'Repo'))).toBe(false);
  expect(one.field('Folder').value).toBe('/work/shop');
  press(one, 'Repo');
  expect(panel(one, 'Repo').open).toBe(true);
});

// How a menu with nothing in it is placed.
const styleOf = (frame: Omit<Frame, 'isStill'>): CSSStyleDeclaration | undefined =>
  mount(
    <NewMenu title="Repo" says="No repo" frame={{ ...frame, isStill: false }}>
      {() => null}
    </NewMenu>,
  ).querySelector('dialog')?.style;

test('a sheet stands on the keyboard of the phone, and a menu on a desktop is not moved by it', () => {
  const visible = { top: 20, height: 400 };
  const sheet = styleOf({ isPhone: true, visible });
  expect(sheet?.bottom).toBe('calc(100% - 420px)');
  expect(sheet?.maxHeight).toBe('340px');
  expect(styleOf({ isPhone: true, visible: null })?.bottom).toBe('');
  expect(styleOf({ isPhone: false, visible })?.bottom).toBe('');
});
