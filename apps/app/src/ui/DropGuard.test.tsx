// @vitest-environment happy-dom
import { expect, test } from 'vitest';

import { mount } from '../../test/mount.ts';
import { useDropGuard } from '../hooks/useDropGuard.ts';

const Guarded = (): null => {
  useDropGuard();
  return null;
};
// Whether the browser may still do what it does with it, and how the pointer looks.
const gives = (type: string, types: string[]): [boolean, string] => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const dataTransfer = { types, dropEffect: 'copy' };
  Object.assign(event, { dataTransfer });
  document.body.dispatchEvent(event);
  return [!event.defaultPrevented, dataTransfer.dropEffect];
};

test('a file that nothing on the page takes is not opened in place of the page', () => {
  expect(gives('drop', ['Files'])).toEqual([true, 'copy']);
  mount(<Guarded />);
  expect(gives('dragover', ['Files'])).toEqual([false, 'none']);
  expect(gives('drop', ['Files'])).toEqual([false, 'none']);
  // Text goes where it is dropped.
  expect(gives('drop', ['text/plain'])).toEqual([true, 'copy']);
});
