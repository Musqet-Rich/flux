// The lists to choose from on a page, each by its label. Not a test itself.
import { act } from 'react';

const of = (page: HTMLElement, label: string): HTMLSelectElement => {
  // What is before the list is its name, and not only how that begins: "Repo", "Reports to".
  const found = [...page.querySelectorAll('label')].find(
    ({ firstChild }) => firstChild?.textContent === label,
  );
  const select = found?.querySelector('select') ?? null;
  if (select === null) throw new Error(`there is nothing to choose for ${label}`);
  return select;
};

const names = (page: HTMLElement, label: string): string[] =>
  [...of(page, label).options].map(({ textContent }) => textContent);

// What is chosen.
const now = (page: HTMLElement, label: string): string | undefined =>
  names(page, label)[of(page, label).selectedIndex];

const choose = (page: HTMLElement, label: string, name: string): void => {
  const at = names(page, label).indexOf(name);
  if (at === -1) throw new Error(`${name} is not among ${names(page, label).join(', ')}`);
  act(() => {
    const select = of(page, label);
    select.selectedIndex = at;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
};

// The window that is open.
const dialog = (page: HTMLElement): HTMLElement => {
  const found = page.querySelector<HTMLElement>('dialog');
  if (found === null) throw new Error('there is no window open');
  return found;
};

export const choosers = { of, names, now, choose, dialog };
