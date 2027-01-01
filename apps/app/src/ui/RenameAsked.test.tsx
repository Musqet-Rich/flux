// @vitest-environment happy-dom
import type { SessionRow } from '@flux/protocol';
import { attachmentLimits } from '@flux/protocol';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { idOf, madeRow, noon } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { setValue } from '../../test/set-value.ts';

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

const named = (title: string, stamp: number): SessionRow =>
  madeRow('one', { title, stamps: { title: stamp } });

// A page with the Director and this session, whose box says that it can do this. `ofLine`: what the one at the
// other end of the line can do.
const pageOf = (features: string[] = ['rename'], ofLine = features): OpenPage => {
  const one = openPage([madeRow('boss'), named('Gate', 7)], {
    features: [attachmentLimits.name, ...ofLine],
  });
  one.box(() => {
    one.seam.line.entries(
      madeValue(20, 'setting', { name: 'director', value: idOf('boss') }),
      madeValue(21, 'box.info', { version: '3.0.0', features }),
    );
  });
  return one;
};
const choices = ({ page }: OpenPage): (string | null)[] =>
  [...page.querySelectorAll('.menu button')].map(({ textContent }) => textContent);
const dialog = ({ page }: OpenPage): HTMLDialogElement | null => page.querySelector('dialog.asked');
const field = (one: OpenPage): HTMLInputElement => {
  const found = dialog(one)?.querySelector('input');
  if (!found) throw new Error('nothing to type in');
  return found;
};
const type = (one: OpenPage, text: string): void => {
  one.box(() => {
    setValue(field(one), text);
  });
};
// As Enter does in a field of a form.
const enter = (one: OpenPage): void => {
  act(() => {
    field(one).form?.requestSubmit();
  });
};
const asked = ({ seam }: OpenPage): unknown[] =>
  seam.line.asked('value.set').map(({ params }) => params);
const change = (value: string, stamp: number): object => ({
  kind: 'session.mark',
  session: idOf('one'),
  body: { name: 'title', value },
  stamp,
});
const openAt = (one: OpenPage): void => {
  one.click('More for Gate');
  one.click('Rename…');
};
const lose = ({ box, seam }: OpenPage): void => {
  box(() => {
    seam.line.events.closed();
  });
};
// The next line, to a box that can do this.
const back = ({ box, seam, parts }: OpenPage, features: string[]): void => {
  box(() => {
    parts.connection.tryNow();
    seam.line.hello({ features });
  });
};
const refuse = async (one: OpenPage, code: string): Promise<void> => {
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('value.set'), code);
  });
  await one.settled();
  await one.settled();
};
const notices = ({ parts }: OpenPage): string[] =>
  parts.places.notices.now().map(({ text }) => text);

test.each<[string, string[], string[]]>([
  ['the box of the session', [], ['rename']],
  ['the box that would write it down', ['rename'], []],
])('a name is not asked for if %s is an older one', (_, features, ofLine) => {
  const one = pageOf(features, ofLine);
  one.click('More for Gate');
  expect(choices(one)).toContain('Delete…');
  expect(choices(one)).not.toContain('Rename…');
  expect(() => one.button('More for boss')).toThrow('there is no button');
});

test('the Director can only be renamed', () => {
  const one = pageOf();
  one.click('More for boss');
  expect(choices(one)).toEqual(['Rename…']);
});

test('Enter saves the name, and it goes once the box has it', async () => {
  const one = pageOf();
  openAt(one);
  expect(dialog(one)?.textContent).toContain('Rename this session');
  expect(field(one).value).toBe('Gate');
  expect(field(one).labels?.[0]?.textContent).toBe('Name');
  type(one, '  The harbour gate ');
  enter(one);
  // Nor is it asked twice.
  enter(one);
  expect(asked(one)).toEqual([change('The harbour gate', 7)]);
  expect(dialog(one)).not.toBeNull();
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('value.set'), { stamp: 8 });
    one.seam.line.live('session', named('The harbour gate', 8));
  });
  await one.settled();
  await one.settled();
  expect(dialog(one)).toBeNull();
  expect(one.button('More for The harbour gate')).toBeDefined();
  expect(one.page.textContent).toContain('Renamed');
});

test('Escape and the button leave the name alone', () => {
  const one = pageOf();
  openAt(one);
  type(one, 'Other');
  // What the browser does at Escape.
  act(() => {
    dialog(one)?.close();
  });
  expect(dialog(one)).toBeNull();
  openAt(one);
  expect(field(one).value).toBe('Gate');
  type(one, 'Other');
  one.click('Leave it as it is');
  expect(dialog(one)).toBeNull();
  expect(asked(one)).toEqual([]);
});

test.each(['   ', '\u200B', '\u202E', '\u2060', '\u3164'])(
  'a name of which nothing can be seen (%j) is not sent, and that is said',
  (typed) => {
    const one = pageOf();
    openAt(one);
    type(one, typed);
    enter(one);
    expect(asked(one)).toEqual([]);
    expect(dialog(one)?.textContent).toContain('A session needs a name.');
    expect(field(one).getAttribute('aria-invalid')).toBe('true');
  },
);

test('if somebody was quicker that is said, and what was typed is kept for another try', async () => {
  const one = pageOf();
  openAt(one);
  type(one, 'Mine');
  enter(one);
  one.box(() => {
    one.seam.line.live('session', named('Theirs', 9));
    one.seam.line.refuse(one.seam.line.last('value.set'), 'newer');
  });
  await one.settled();
  await one.settled();
  expect(dialog(one)?.textContent).toContain(
    'It was changed somewhere else just now. It is called “Theirs” now. Save again to call it this.',
  );
  expect(field(one).value).toBe('Mine');
  enter(one);
  expect(asked(one)).toEqual([change('Mine', 7), change('Mine', 9)]);
});

test('the first try goes by the name that was seen, also if there is another by then', () => {
  const one = pageOf();
  openAt(one);
  type(one, 'Mine');
  one.box(() => {
    one.seam.line.live('session', named('Theirs', 9));
  });
  enter(one);
  expect(asked(one)).toEqual([change('Mine', 7)]);
});

test('after a refusal the window says the name of each moment, and a try goes by that', async () => {
  const one = pageOf();
  openAt(one);
  type(one, 'Mine');
  enter(one);
  one.box(() => {
    one.seam.line.live('session', named('Theirs', 9));
  });
  await refuse(one, 'newer');
  one.box(() => {
    one.seam.line.live('session', named('Third', 11));
  });
  expect(dialog(one)?.querySelector('output')?.textContent).toBe(
    'It was changed somewhere else just now. It is called “Third” now. Save again to call it this.',
  );
  enter(one);
  expect(asked(one)).toEqual([change('Mine', 7), change('Mine', 11)]);
});

test('while the window waits it says so, and its button only closes it', async () => {
  const one = pageOf();
  openAt(one);
  type(one, 'Mine');
  enter(one);
  expect(dialog(one)?.querySelector('output')?.textContent).toBe('Sent. Waiting for your box.');
  expect(field(one).getAttribute('aria-invalid')).toBe('false');
  expect(() => one.button('Leave it as it is')).toThrow('there is no button');
  one.click('Close');
  expect(dialog(one)).toBeNull();
  // The answer is said on the page then, and leaves alone what was opened since.
  one.click('More for boss');
  one.click('Rename…');
  await refuse(one, 'newer');
  expect(notices(one)).toEqual(['Not renamed. It was changed somewhere else just now.']);
  expect(one.page.textContent).toContain('Not renamed. It was changed somewhere else just now.');
  expect(dialog(one)?.querySelector('output')?.textContent).toBe('');
});

test('a name that was taken does not close the window of another session', async () => {
  const one = pageOf();
  openAt(one);
  type(one, 'Mine');
  enter(one);
  one.click('Close');
  one.click('More for boss');
  one.click('Rename…');
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('value.set'), { stamp: 8 });
  });
  await one.settled();
  await one.settled();
  expect(notices(one)).toEqual(['Renamed']);
  expect(field(one).value).toBe('boss');
});

test('without a line nothing is sent, then or later, and the window says so', async () => {
  const one = pageOf();
  openAt(one);
  type(one, 'Mine');
  lose(one);
  enter(one);
  await one.settled();
  expect(dialog(one)?.textContent).toContain(
    'No box can be reached now. Try again when you are connected.',
  );
  expect(notices(one)).toEqual([]);
  expect(field(one).value).toBe('Mine');
  type(one, 'Mine too');
  back(one, [attachmentLimits.name, 'rename']);
  await one.settled();
  expect(asked(one)).toEqual([]);
  enter(one);
  expect(asked(one)).toEqual([change('Mine too', 7)]);
});

test('an older box that is reached while the window is open gets no name', async () => {
  const one = pageOf();
  openAt(one);
  type(one, 'Mine');
  lose(one);
  back(one, [attachmentLimits.name]);
  enter(one);
  await one.settled();
  expect(asked(one)).toEqual([]);
  expect(dialog(one)?.textContent).toContain('is an older one and cannot rename a session.');
});

test('one on its way is sent again to a box that can rename, and to no other', async () => {
  const one = pageOf();
  openAt(one);
  type(one, 'Mine');
  enter(one);
  lose(one);
  back(one, [attachmentLimits.name, 'rename']);
  expect(asked(one)).toEqual([change('Mine', 7)]);
  lose(one);
  back(one, [attachmentLimits.name]);
  await one.settled();
  await one.settled();
  expect(asked(one)).toEqual([]);
  const unknown = 'The connection broke, so it may or may not have the new name.';
  expect(dialog(one)?.querySelector('output')?.textContent).toBe(unknown);
  expect(notices(one)).toEqual([unknown]);
});
