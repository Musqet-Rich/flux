// @vitest-environment happy-dom
import { attachmentLimits } from '@flux/protocol';
import { afterEach, beforeAll, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { madeRow, noon } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';

beforeEach(() => {
  vi.useFakeTimers({ now: noon, toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});
// This page has no popovers.
beforeAll(() => {
  Object.assign(HTMLElement.prototype, {
    showPopover: vi.fn<() => void>(),
    hidePopover: vi.fn<() => void>(),
  });
});

// A page with one session, that can be renamed.
const pageOf = (): OpenPage => {
  const one = openPage([madeRow('one', { title: 'Gate' })], {
    features: [attachmentLimits.name, 'rename'],
  });
  one.box(() => {
    one.seam.line.entries(madeValue(21, 'box.info', { version: '3.0.0', features: ['rename'] }));
  });
  return one;
};

test.each(['Rename…', 'Delete…'])(
  'the button has the focus before the menu opens, and before the window of %s',
  (label) => {
    const one = pageOf();
    const button = one.button('More for Gate');
    const shown = vi.spyOn(HTMLElement.prototype, 'showPopover');
    const had: (Element | null)[] = [];
    shown.mockImplementation(() => {
      had.push(document.activeElement);
    });
    one.click('More for Gate');
    expect(had).toEqual([button]);
    // In some browsers a tap on a choice takes the focus out of the menu.
    one.button(label).blur();
    const opened = vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(() => {
      had.push(document.activeElement);
    });
    onTestFinished(() => {
      opened.mockRestore();
    });
    one.click(label);
    expect(had).toEqual([button, button]);
  },
);
