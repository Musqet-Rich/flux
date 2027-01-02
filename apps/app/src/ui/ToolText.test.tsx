// @vitest-environment happy-dom
import { act } from 'react';
import { expect, onTestFinished, test, vi } from 'vitest';

import { until } from '../../test/hand-files.ts';
import { box } from '../../test/hand-line.ts';
import { idOf, madeState } from '../../test/made-row.ts';
import { openChat } from '../../test/open-chat.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';
import { openTools } from '../../test/open-tools.ts';

const { tool, answer, rows, press, opened, shown } = openTools;

const rowOf = (one: OpenPage, at = 0): HTMLElement | null | undefined =>
  rows(one)[at]?.querySelector<HTMLElement>('button');
const did = ({ page }: OpenPage): string => page.querySelector('.did')?.textContent ?? '';
const texts = ({ seam }: OpenPage): object[] =>
  seam.line
    .asked('detail.get')
    .flatMap(({ params, to }) =>
      JSON.stringify(params).includes('"text"') ? [{ params, to }] : [],
    );

// What is copied from now on.
const clipboard = (): string[] => {
  const held: string[] = [];
  Reflect.deleteProperty(globalThis, 'ClipboardItem');
  const spy = vi.spyOn(navigator.clipboard, 'writeText').mockImplementation((text) => {
    held.push(text);
    return Promise.resolve();
  });
  onTestFinished(() => {
    spy.mockRestore();
    vi.unstubAllGlobals();
  });
  return held;
};

const openOne = async (): Promise<OpenPage> => {
  const one = await opened([tool('a'), tool('b', { state: 'failed' })]);
  press(rowOf(one));
  return one;
};

test('a tool opens, and shows what it was given and what it gave back', async () => {
  const one = await openOne();
  expect(texts(one)).toEqual([{ params: { sort: 'text', id: 'a', from: 0, turn: 't1' }, to: box }]);
  expect(did(one)).toBe('Loading');
  await answer(one, 'command: ls\n\na.ts\n\nb.ts\n', { given: 11 });
  await until(() => {
    expect(shown(one)).toEqual(['Given: command: ls', 'Gave back: a.ts\n\nb.ts\n']);
  });
  expect(texts(one)).toHaveLength(1);
});

test('one that failed opens too, and says if it gave back nothing', async () => {
  const one = await openOne();
  press(rowOf(one, 1));
  await answer(one, 'command: ls', { given: 11 });
  await until(() => {
    expect(shown(one)).toEqual(['Given: command: ls']);
  });
  expect(one.page.textContent).toContain('It gave back no text.');
});

test('an older box does not tell the two apart, so nor does the app', async () => {
  const one = await openOne();
  await answer(one, 'command: ls\n\na.ts');
  await until(() => {
    expect(shown(one)).toEqual(['Given and gave back: command: ls\n\na.ts']);
  });
  expect(one.page.querySelector('.did b')).toBeNull();
});

test('nothing in it becomes a part of the page, and what cannot be seen is marked', async () => {
  const text =
    '<img src=x onerror=alert(1)> **b** [l](https://example.invalid) https://example.invalid\u200B';
  const one = await openOne();
  await answer(one, `command: x\n\n${text}`, { given: 10 });
  await until(() => {
    expect(shown(one)[1]).toBe(`Gave back: ${text.slice(0, -1)}[U+200B]`);
  });
  expect(one.page.querySelectorAll('.did :is(img, a, strong, p)')).toHaveLength(0);
});

test('a long one comes in parts, and what is there stays if the next does not come', async () => {
  const whole = 'command: x\n\none two three';
  const one = await openOne();
  await answer(one, whole, { to: 15, given: 10 });
  await until(() => {
    expect(shown(one)).toEqual(['Given: command: x', 'Gave back: one']);
  });
  expect(did(one)).toContain('The first 15 bytes of 25 bytes.');
  one.click('Show more');
  one.click('Show more');
  expect(texts(one)).toHaveLength(2);
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('detail.get'), 'no_answer');
  });
  await until(() => {
    expect(did(one)).toContain('This could not be loaded: there was no answer in time.');
  });
  expect(shown(one)[1]).toBe('Gave back: one');
  expect(did(one)).not.toContain('Show more');
  act(() => {
    one.button('Try again').focus();
  });
  one.click('Try again');
  expect(texts(one).at(-1)).toMatchObject({ params: { from: 15 } });
  await answer(one, whole, { from: 15, given: 10 });
  await until(() => {
    expect(shown(one)[1]).toBe('Gave back: one two three');
  });
  expect(did(one)).not.toContain('The first');
  expect(document.activeElement).toBe(rowOf(one));
});

test('another text under the same id is never put behind the first part of this one', async () => {
  const one = await openOne();
  await answer(one, 'command: x\n\none two three', { to: 15, given: 10 });
  await until(() => {
    expect(did(one)).toContain('The first');
  });
  one.click('Show more');
  await answer(one, 'command: y\n\nnew', { from: 15, given: 10 });
  await until(() => {
    expect(did(one)).toContain('There is another text by now.');
  });
  expect(shown(one)[1]).toBe('Gave back: one');
  one.click('Load again');
  await answer(one, 'command: y\n\nnew', { given: 10 });
  await until(() => {
    expect(shown(one)).toEqual(['Given: command: y', 'Gave back: new']);
  });
});

test('a line that breaks while it loads is said, and it comes once there is one again', async () => {
  const one = await openOne();
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  one.box(() => {
    one.seam.line.events.closed();
  });
  expect(did(one)).toBe('There is no connection. This is loaded once there is one.');
  one.box(() => {
    vi.advanceTimersByTime(1000);
    one.seam.line.hello();
  });
  vi.useRealTimers();
  expect(texts(one)).toHaveLength(1);
  await answer(one, 'out', { given: 0 });
  await until(() => {
    expect(shown(one)).toEqual(['Gave back: out']);
  });
});

test('once closed nothing of it is left, also of a part that was on its way', async () => {
  const one = await openOne();
  press(rowOf(one));
  await answer(one, 'the secret', { given: 0 });
  expect(one.page.textContent).not.toContain('the secret');
  press(rowOf(one));
  expect(did(one)).toBe('Loading');
  expect(texts(one)).toHaveLength(2);
});

test('each of the two is copied alone, and whole also if only its beginning is shown', async () => {
  const held = clipboard();
  const whole = 'command: x\n\none two three';
  const one = await openOne();
  await answer(one, whole, { to: 15, given: 10 });
  await until(() => {
    expect(shown(one)).toHaveLength(2);
  });
  one.click('Copy: Gave back');
  one.click('Copy: Gave back');
  expect(texts(one)).toHaveLength(2);
  await answer(one, whole, { from: 15, given: 10 });
  await until(() => {
    expect(held).toEqual(['one two three']);
  });
  expect(shown(one)[1]).toBe('Gave back: one');
});

test('while the turn runs, what is over opens and what runs does not', async () => {
  const turn = { id: 't2', openedBy: 'message' } as const;
  const one = openChat({ state: madeState({ run: 'working', doing: 'turn', turn }) });
  const live = { session: idOf('one'), turn: 't2', name: 'Read' };
  one.box(() => {
    for (const [id, state] of Object.entries({ a: 'done', b: 'failed', c: 'running' }))
      one.seam.line.live('tool', { ...live, id, title: id, state });
  });
  press(one.page.querySelector<HTMLElement>('.act > button'));
  expect(rows(one).map((row) => row.querySelector('button') !== null)).toEqual([true, true, false]);
  press(rowOf(one));
  expect(texts(one)).toEqual([{ params: { sort: 'text', id: 'a', from: 0, turn: 't2' }, to: box }]);
  await answer(one, 'file: a\n\ntext', { given: 7 });
  await until(() => {
    expect(shown(one)).toEqual(['Given: file: a', 'Gave back: text']);
  });
});

test('of the same length it is another text too, if what went in is not as long', async () => {
  const one = await openOne();
  await answer(one, 'command: x\n\none two', { to: 15, given: 10 });
  await until(() => {
    expect(did(one)).toContain('The first');
  });
  one.click('Show more');
  await answer(one, 'command: xy\n\nne two', { from: 15, given: 11 });
  await until(() => {
    expect(did(one)).toContain('There is another text by now.');
  });
  expect(shown(one)[1]).toBe('Gave back: one');
});

test('what is another text by now is not copied, as nobody has seen it', async () => {
  const held = clipboard();
  const one = await openOne();
  await answer(one, 'command: x\n\none two', { to: 15, given: 10 });
  await until(() => {
    expect(did(one)).toContain('The first');
  });
  one.click('Copy: Given');
  await answer(one, 'out', { from: 15, given: 0 });
  await until(() => {
    expect(one.page.textContent).toContain('Not copied');
  });
  expect(held).toEqual([]);
  expect(texts(one)).toHaveLength(2);
});

test('once closed nothing more is asked or copied', async () => {
  const held = clipboard();
  const one = await openOne();
  await answer(one, 'command: x\n\none two', { to: 15, given: 10 });
  await until(() => {
    expect(did(one)).toContain('The first');
  });
  one.click('Copy: Gave back');
  press(rowOf(one));
  await answer(one, 'command: x\n\none two', { from: 15, given: 10 });
  expect(held).toEqual([]);
  press(rowOf(one));
  press(rowOf(one));
  const before = texts(one).length;
  vi.useFakeTimers();
  onTestFinished(() => {
    vi.useRealTimers();
  });
  one.box(() => {
    one.seam.line.events.closed();
  });
  one.box(() => {
    vi.advanceTimersByTime(1000);
    one.seam.line.hello();
  });
  expect(before).toBe(3);
  // A new line, on which all that is still wanted would be asked anew.
  expect(texts(one)).toEqual([]);
});

test('that it is here is said to whoever cannot see it', async () => {
  const one = await openOne();
  await answer(one, 'command: ls', { given: 11 });
  await until(() => {
    expect(one.page.querySelector('.did output.unseen')?.textContent).toBe('Loaded');
  });
});
