// @vitest-environment happy-dom
import { act } from 'react';
import { expect, test } from 'vitest';

import { until } from '../../test/hand-files.ts';
import { box, made } from '../../test/hand-line.ts';
import { madeCommand } from '../../test/made-beside.ts';
import { idOf } from '../../test/made-row.ts';
import { openChat } from '../../test/open-chat.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';
import { openTools } from '../../test/open-tools.ts';

const { tool, turnOf, answer, list, rows, press, opened } = openTools;

const otherBox = 'box-box-box-box-box-02';

const lineOf = ({ page }: OpenPage): HTMLElement | null =>
  page.querySelector<HTMLElement>('.item .act > button');
const textsOf = (one: OpenPage): string[] =>
  rows(one).map(({ textContent }) => textContent.replaceAll(/\s+/gu, ' ').trim());
const steps = ({ page }: OpenPage): string => page.querySelector('.steps')?.textContent ?? '';
const asked = ({ seam }: OpenPage): object[] =>
  seam.line.asked('detail.get').map(({ params, to }) => ({ params, to }));

test('the line of a turn opens the list of its tools, asked of the box that ran it', async () => {
  const one = openChat({}, [turnOf(2)]);
  expect(lineOf(one)?.textContent).toBe('This turn used 2 tools');
  expect(lineOf(one)?.getAttribute('aria-expanded')).toBe('false');
  expect(asked(one)).toEqual([]);
  press(lineOf(one));
  expect(lineOf(one)?.getAttribute('aria-expanded')).toBe('true');
  expect(steps(one)).toBe('Loading');
  expect(asked(one)).toEqual([{ params: { sort: 'tools', id: 't1', from: 0 }, to: box }]);
  await list(one, [tool('a'), tool('b', { name: 'Read', title: 'b.ts', state: 'failed' })]);
  await until(() => {
    expect(textsOf(one)).toEqual(['Bash run a', 'Read b.ts failed']);
  });
  expect(asked(one)).toHaveLength(1);
  press(lineOf(one));
  expect(one.page.querySelector('.steps')).toBeNull();
});

test.each([
  ['did not say how many', turnOf(null, { files: 2 }), 'This turn changed 2 files'],
  ['used none and failed', turnOf(0, { how: 'failed' }), 'This turn failed'],
])('a turn that %s is a line that does not open', (_, turn, text) => {
  const one = openChat({}, [turn]);
  expect(one.page.querySelector('.item .fact')?.textContent).toBe(text);
  expect(lineOf(one)).toBeNull();
});

test('one that failed and used tools says so in the colour of it, and opens', () => {
  const one = openChat({}, [turnOf(3, { how: 'failed', reason: 'overloaded' })]);
  const text = 'This turn failed (overloaded). This turn used 3 tools';
  expect(lineOf(one)?.querySelector('.bad')?.textContent).toBe(text);
});

test('what its box no longer has is said, with nothing to press', async () => {
  const one = openChat({}, [turnOf(2)]);
  press(lineOf(one));
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('detail.get'), 'not_found');
  });
  await until(() => {
    expect(steps(one)).toBe('The details of this turn are no longer kept, or never were.');
  });
  expect(one.page.querySelector('.steps button')).toBeNull();
});

test.each([
  ['a refusal', 'failed', 'This could not be loaded: its box had a fault.'],
  ['a box that is away', 'away', 'This could not be loaded: its box could not be reached.'],
])('after %s it can be tried again, and the keyboard keeps a place', async (_, code, text) => {
  const one = openChat({}, [turnOf(1)]);
  press(lineOf(one));
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('detail.get'), code, 'words of the box');
  });
  await until(() => {
    expect(steps(one)).toBe(`${text}Try again`);
  });
  act(() => {
    one.button('Try again').focus();
  });
  one.click('Try again');
  one.click('Try again');
  expect(asked(one)).toHaveLength(2);
  await list(one, [tool('a')]);
  await until(() => {
    expect(textsOf(one)).toEqual(['Bash run a']);
  });
  expect(document.activeElement).toBe(lineOf(one));
});

test('a list that makes no sense is no list', async () => {
  const one = openChat({}, [turnOf(1)]);
  press(lineOf(one));
  await answer(one, '[{"id":"a b"}]');
  await until(() => {
    expect(steps(one)).toContain('its box gave an answer that makes no sense');
  });
});

test('a turn with very many shows a hundred at once', async () => {
  const one = await opened(Array.from({ length: 150 }, (_, at) => tool(`n${String(at)}`)));
  expect(rows(one)).toHaveLength(100);
  act(() => {
    one.button('Show more').focus();
  });
  one.click('Show more');
  expect(rows(one)).toHaveLength(150);
  expect(document.activeElement).toBe(rows(one)[100]?.querySelector('button'));
  expect(steps(one)).not.toContain('Show more');
});

test('tools of which the box has nothing are counted', async () => {
  const one = await opened([tool('a')], 3);
  expect(steps(one)).toContain('1 of 3 tools is listed.');
});

test('a title is text, and shows what cannot be seen in it', async () => {
  const one = await opened([tool('a', { title: '<b>x</b>\u202E' })]);
  expect(textsOf(one)).toEqual(['Bash <b>x</b>[U+202E]']);
});

test('of a session that has moved, the box is asked that ran the turn', () => {
  const one = openChat({});
  const [kind, body] = turnOf(1);
  one.box(() => {
    one.seam.line.entries(made({ seq: 5, kind, body, log: `${otherBox}.run1` }));
  });
  press(lineOf(one));
  expect(asked(one)).toMatchObject([{ to: otherBox }]);
});

test('the line of a turn that somebody stopped opens too', () => {
  const one = openChat({}, [], [], false);
  const [kind, body] = turnOf(2, { how: 'stopped' });
  const stop = { id: 'c1', to: idOf('one'), name: 'session.stop', args: { turn: 't1' } };
  const command = madeCommand('command', 1, { ...stop, by: `app:${box}`, until: 9 });
  one.box(() => {
    one.seam.line.pageBeside([made({ seq: 5, kind, body })], [command]);
  });
  expect(lineOf(one)?.textContent).toBe('Stopped by you. This turn used 2 tools');
  press(lineOf(one));
  expect(asked(one)).toMatchObject([{ params: { sort: 'tools', id: 't1' } }]);
});

test('a list that is closed while it loads is not loaded to its end', async () => {
  const one = openChat({}, [turnOf(2)]);
  press(lineOf(one));
  press(lineOf(one));
  await answer(one, JSON.stringify([tool('a'), tool('b')]), { to: 10 });
  expect(asked(one)).toHaveLength(1);
});
