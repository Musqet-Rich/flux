// @vitest-environment happy-dom
import type { ReactElement } from 'react';
import { act, useState } from 'react';
import { expect, test, vi } from 'vitest';

import { mount } from '../../test/mount.ts';
import { ChoiceList } from './ChoiceList.tsx';

const before = [
  { value: null, name: 'None' },
  { value: 'address', name: 'By its address' },
];
const picked: (string | null)[] = [];
const pick = (value: string | null): void => {
  picked.push(value);
};

const List = (): ReactElement => {
  const [options, setOptions] = useState(before);
  const comes = (): void => {
    setOptions(before.toSpliced(1, 0, { value: 'web', name: 'web' }));
  };
  return (
    <>
      <button type="button" onClick={comes}>
        It comes
      </button>
      <ChoiceList label="Repo" value={null} isStill={false} {...{ options, pick }} />
    </>
  );
};

test('a line that is pressed while the list comes stays what it was', () => {
  const page = mount(<List />);
  const pressed = page.querySelectorAll('input')[1];
  act(() => {
    page.querySelector('button')?.click();
  });
  expect([...page.querySelectorAll('bdi')].map((one) => one.textContent)).toEqual([
    'None',
    'web',
    'By its address',
  ]);
  act(() => {
    pressed?.click();
  });
  expect(picked).toEqual(['address']);
});

test('Enter and Space on a line are used up, or they would press what the keyboard goes back to', () => {
  const done = vi.fn<() => void>();
  const options = [
    { value: 'web', name: 'web' },
    { value: 'shop', name: 'shop' },
    { value: 'address', name: 'By its address', hasMore: true },
  ];
  const page = mount(
    <ChoiceList label="Repo" value="web" isStill={false} {...{ options, pick, done }} />,
  );
  const isUsedUp = (at: number, type: string, key: string): boolean => {
    const event = new KeyboardEvent(type, { key, bubbles: true, cancelable: true });
    act(() => {
      page.querySelectorAll('input')[at]?.dispatchEvent(event);
    });
    return event.defaultPrevented;
  };
  expect(isUsedUp(2, 'keydown', 'Enter')).toBe(false);
  // A browser makes a click of it, and that chooses the line.
  expect(isUsedUp(1, 'keyup', ' ')).toBe(false);
  expect(done).not.toHaveBeenCalled();
  expect(isUsedUp(0, 'keydown', 'Enter')).toBe(true);
  expect(done).toHaveBeenCalledOnce();
  expect(isUsedUp(0, 'keyup', ' ')).toBe(true);
  expect(done).toHaveBeenCalledTimes(2);
});
