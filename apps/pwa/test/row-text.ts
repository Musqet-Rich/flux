import type { DOMWrapper } from '@vue/test-utils';

// A timeline row's text without the time stamp a message bubble ends with (EventItem.vue), so a
// test about what a row says doesn't depend on the clock or the test machine's time zone.

export const rowText = (row: DOMWrapper<Element>): string => {
  const copy = row.element.cloneNode(true) as Element;
  for (const stamp of copy.querySelectorAll('.stamp')) stamp.remove();
  return (copy.textContent ?? '').trim();
};
