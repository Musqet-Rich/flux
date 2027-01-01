// The things to choose from on a page, each by its label: a list that opens, or a group with one line for
// each. Not a test itself.
import { act } from 'react';

interface Choosable {
  element: HTMLSelectElement | HTMLFieldSetElement;
  names: string[];
  // Which one is chosen.
  at: number;
  offs: boolean[];
  choose: (at: number) => void;
}

const ofGroup = (element: HTMLFieldSetElement): Choosable => {
  const all = [...element.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
  return {
    element,
    names: all.map((one) => one.closest('label')?.querySelector('bdi')?.textContent ?? ''),
    at: all.findIndex(({ checked }) => checked),
    offs: all.map(({ disabled }) => disabled),
    choose: (at) => {
      all[at]?.click();
    },
  };
};

const ofSelect = (element: HTMLSelectElement): Choosable => ({
  element,
  names: [...element.options].map(({ textContent }) => textContent),
  at: element.selectedIndex,
  offs: [...element.options].map(({ disabled }) => disabled),
  choose: (at) => {
    element.selectedIndex = at;
    element.dispatchEvent(new Event('change', { bubbles: true }));
  },
});

const find = (page: HTMLElement, label: string): Choosable => {
  // What is before the list is its name, and not only how that begins: "Repo", "Reports to".
  const found = [...page.querySelectorAll('label, legend')].find(
    ({ firstChild }) => firstChild?.textContent === label,
  );
  const select = found?.querySelector('select') ?? null;
  if (select !== null) return ofSelect(select);
  const group = found?.closest('fieldset') ?? null;
  if (found?.tagName === 'LEGEND' && group !== null) return ofGroup(group);
  throw new Error(`there is nothing to choose for ${label}`);
};

const of = (page: HTMLElement, label: string): Choosable['element'] => find(page, label).element;
const names = (page: HTMLElement, label: string): string[] => find(page, label).names;

// What is chosen.
const now = (page: HTMLElement, label: string): string | undefined => {
  const { names: all, at } = find(page, label);
  return all[at];
};

// Each by its name, and whether it can be chosen.
const lines = (page: HTMLElement, label: string): [string, boolean][] => {
  const { names: all, offs } = find(page, label);
  return all.map((name, at) => [name, offs[at] === false]);
};

const choose = (page: HTMLElement, label: string, name: string): void => {
  const { names: all, choose: take } = find(page, label);
  const at = all.indexOf(name);
  if (at === -1) throw new Error(`${name} is not among ${all.join(', ')}`);
  act(() => {
    take(at);
  });
};

// The window that is open. The menus of a new session are always there.
const dialog = (page: HTMLElement): HTMLElement => {
  const found = page.querySelector<HTMLElement>('dialog:not(.new-menu)');
  if (found === null) throw new Error('there is no window open');
  return found;
};

export const choosers = { of, names, now, lines, choose, dialog };
