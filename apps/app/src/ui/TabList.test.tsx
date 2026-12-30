// @vitest-environment happy-dom
import type { ReactElement } from 'react';
import { act, useState } from 'react';
import { expect, test } from 'vitest';

import { mount } from '../../test/mount.ts';
import { TabList } from './TabList.tsx';

const tabs = ['One', 'Two', 'Three'].map((name) => ({ id: name.toLowerCase(), name }));
const idOf = (id: string): string => `tab-${id}`;

const Tabs = (): ReactElement => {
  const [chosen, choose] = useState('one');
  return <TabList {...{ tabs, chosen, choose, idOf }} panelId="panel" />;
};

const press = (key: string): void => {
  act(() => {
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
};

test('the arrows go from tab to tab and round, and one of them is in the way of the Tab key', () => {
  const page = mount(<Tabs />);
  const all = [...page.querySelectorAll<HTMLElement>('[role="tab"]')];
  const chosen = (): (string | null)[] =>
    all
      .filter((one) => one.getAttribute('aria-selected') === 'true')
      .map(({ textContent }) => textContent);
  all[0]?.focus();
  press('ArrowRight');
  expect([document.activeElement, chosen()]).toEqual([all[1], ['Two']]);
  press('ArrowLeft');
  press('ArrowLeft');
  expect([document.activeElement, chosen()]).toEqual([all[2], ['Three']]);
  press('Enter');
  expect(all.map(({ tabIndex }) => tabIndex)).toEqual([-1, -1, 0]);
});
