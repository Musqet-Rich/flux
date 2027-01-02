// @vitest-environment happy-dom
import { act } from 'react';
import { expect, onTestFinished, test, vi } from 'vitest';

import { until } from '../../test/hand-files.ts';
import { made } from '../../test/hand-line.ts';
import { idOf, madeState } from '../../test/made-row.ts';
import { openChat } from '../../test/open-chat.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';
import { openTools } from '../../test/open-tools.ts';

const { tool, answer, list, rows, press, shown } = openTools;

const turn = { id: 't2', openedBy: 'message' } as const;

const foldOf = ({ page }: OpenPage): HTMLElement | null =>
  page.querySelector<HTMLElement>('.act > button');
const rowOf = (one: OpenPage, at: number): HTMLElement | null | undefined =>
  rows(one)[at]?.querySelector<HTMLElement>('button');
const live = ({ box, seam }: OpenPage, id: string, more: object = {}): void => {
  box(() => {
    seam.line.live('tool', { session: idOf('one'), turn: 't2', ...tool(id), ...more });
  });
};
const ends = ({ box, seam }: OpenPage, tools: number | null = 2): void => {
  const body = { turn: 't2', how: 'finished', read: [], tools };
  box(() => {
    seam.line.entries(made({ seq: 100, kind: 'turn.ended', body }));
  });
};
const focus = (one: HTMLElement | null | undefined): void => {
  act(() => {
    one?.focus();
  });
};

const named = (many: number): { id: string }[] =>
  Array.from({ length: many }, (_, at) => ({ id: `n${String(at)}` }));

// A turn that runs, with two tools that are over and one that is not.
const running = (): OpenPage => {
  const one = openChat({ state: madeState({ run: 'working', doing: 'turn', turn }) });
  live(one, 'a');
  live(one, 'b');
  live(one, 'c', { state: 'running' });
  press(foldOf(one));
  return one;
};

// The second is open, with the first part of its text, and scrolled.
const reading = async (): Promise<OpenPage> => {
  const one = running();
  press(rowOf(one, 1));
  await answer(one, 'command: b\n\none two', { to: 15, given: 10 });
  await until(() => {
    expect(shown(one)).toEqual(['Given: command: b', 'Gave back: one']);
  });
  Object.assign(one.page.querySelectorAll('.did .lines')[1] ?? {}, { scrollTop: 70 });
  return one;
};

const breaks = (one: OpenPage, entries: string[] = [], older = false): void => {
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
  one.box(() => {
    one.seam.line.page(entries, 99, older);
  });
  vi.useRealTimers();
};

test('a short break leaves what is over, what is open in it, and the keyboard where it is', async () => {
  const one = await reading();
  focus(rowOf(one, 1));
  breaks(one);
  expect(rows(one).map(({ textContent }) => textContent.trim())).toEqual([
    expect.stringContaining('run a'),
    expect.stringContaining('run b'),
  ]);
  expect(shown(one)[1]).toBe('Gave back: one');
  expect(document.activeElement).toBe(rowOf(one, 1));
  live(one, 'c', { state: 'running' });
  expect(rows(one)).toHaveLength(3);
});

test('when the turn ends its line opens with what was open, as far as it was read', async () => {
  const one = await reading();
  focus(rowOf(one, 1));
  ends(one);
  expect(foldOf(one)?.textContent).toBe('This turn used 2 tools');
  expect(foldOf(one)?.getAttribute('aria-expanded')).toBe('true');
  expect(one.page.textContent).not.toContain('Latest tools');
  // All of it at once, and not asked for a second time.
  expect(shown(one)).toEqual(['Given: command: b', 'Gave back: one']);
  expect(one.page.querySelectorAll('.did .lines')[1]?.scrollTop).toBe(70);
  expect(document.activeElement).toBe(rowOf(one, 1));
  expect(one.seam.line.last('detail.get').params).toMatchObject({ sort: 'tools', id: 't2' });
  const row = rowOf(one, 1);
  await list(one, [tool('a'), tool('b'), tool('c')]);
  await until(() => {
    expect(rows(one)).toHaveLength(3);
  });
  expect(rowOf(one, 1)).toBe(row);
  expect(shown(one)).toHaveLength(2);
  one.click('Show more');
  await answer(one, 'command: b\n\none two', { from: 15, given: 10 });
  await until(() => {
    expect(shown(one)[1]).toBe('Gave back: one two');
  });
});

test('if the keyboard was at the list it is then at the line', () => {
  const one = running();
  focus(foldOf(one));
  ends(one);
  expect(document.activeElement).toBe(foldOf(one));
  expect(foldOf(one)?.textContent).toBe('This turn used 2 tools');
});

test('if it was at a tool that still ran, and is not handed on, too', () => {
  const one = running();
  const title = rows(one)[2];
  title?.setAttribute('tabindex', '-1');
  focus(title);
  expect(document.activeElement).toBe(title);
  ends(one);
  expect(document.activeElement).toBe(foldOf(one));
});

test('a list that was closed stays closed, and nothing is asked', () => {
  const one = running();
  press(foldOf(one));
  ends(one);
  expect(foldOf(one)?.getAttribute('aria-expanded')).toBe('false');
  expect(one.seam.line.asked('detail.get')).toEqual([]);
});

test('once closed, nothing of it comes back when it is opened again', async () => {
  const one = await reading();
  ends(one);
  press(foldOf(one));
  press(foldOf(one));
  expect(rows(one)).toEqual([]);
  await list(one, [tool('a'), tool('b')]);
  await until(() => {
    expect(rows(one)).toHaveLength(2);
  });
  expect(rowOf(one, 1)?.getAttribute('aria-expanded')).toBe('false');
  expect(one.page.querySelector('.did')).toBeNull();
});

test('a turn that ended during a break is not shown as running, and its line is open', () => {
  const one = running();
  const body = { turn: 't2', how: 'finished', read: [], tools: 3 };
  breaks(one, [made({ seq: 100, kind: 'turn.ended', body })]);
  expect(one.page.textContent).not.toContain('Latest tools');
  expect(foldOf(one)?.textContent).toBe('This turn used 3 tools');
  expect(foldOf(one)?.getAttribute('aria-expanded')).toBe('true');
});

// A turn that runs, with as many tools that are over, and the last one open.
const withMany = async (many: number): Promise<OpenPage> => {
  const one = openChat({ state: madeState({ run: 'working', doing: 'turn', turn }) });
  for (const { id } of named(many)) live(one, id);
  press(foldOf(one));
  press(rowOf(one, many - 1));
  await answer(one, 'out', { given: 0 });
  await until(() => {
    expect(shown(one)).toEqual(['Gave back: out']);
  });
  return one;
};

test('all that were shown while the turn ran stay, with one that is open far down', async () => {
  const one = await withMany(130);
  focus(rowOf(one, 129));
  ends(one, 130);
  expect(rows(one)).toHaveLength(130);
  expect(document.activeElement).toBe(rowOf(one, 129));
  // Closed before the whole list is here.
  press(rowOf(one, 129));
  await list(
    one,
    named(130).map(({ id }) => tool(id)),
  );
  await until(() => {
    expect(one.page.querySelector('.steps > .load')?.textContent).toBe('Loaded');
  });
  expect(rows(one)).toHaveLength(130);
  expect(document.activeElement).toBe(rowOf(one, 129));
});

test('also if the whole list has others before them, and none is open by then', async () => {
  const one = await withMany(130);
  ends(one, 250);
  press(rowOf(one, 129));
  const before = named(120).map(({ id }) => tool(`sub-${id}`));
  await list(one, [...before, ...named(130).map(({ id }) => tool(id))]);
  await until(() => {
    expect(rows(one)).toHaveLength(250);
  });
});

test('if nothing was handed on, one that is open far down is shown, and stays when closed', async () => {
  const one = await withMany(130);
  // More was missed than a page has, so the chat is read anew and the list of the running turn is gone.
  breaks(one, [made({ seq: 99 })], true);
  one.box(() => {
    one.seam.line.page([made({ seq: 99 })], 99, true);
  });
  expect(rows(one)).toHaveLength(0);
  ends(one, 140);
  await list(
    one,
    named(140).map(({ id }) => tool(id)),
  );
  await until(() => {
    expect(rows(one)).toHaveLength(130);
  });
  press(rowOf(one, 129));
  expect(rows(one)).toHaveLength(130);
});
