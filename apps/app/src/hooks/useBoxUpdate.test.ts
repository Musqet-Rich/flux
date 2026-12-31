// @vitest-environment happy-dom
import type { BoxUpdate } from '@flux/protocol';
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { result } from '../../test/hand-line.ts';
import { handNetwork, people } from '../../test/hand-network.ts';
import { madeValue } from '../../test/made-value.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';

const { workshop, harbour } = people;
const now = Date.UTC(2026, 11, 31);
const look = 'Look for a newer version';
let seq = 1000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
});
afterEach(() => {
  vi.useRealTimers();
});

const begin = (leaves?: string): OpenPage =>
  openPage([], {
    settings: { page: 'boxes' },
    network: handNetwork(),
    ...(leaves !== undefined && { leaves }),
  });
// Of the box connected to. Without `checkedAt` it has heard of no release for a day.
const says = (one: OpenPage, update: BoxUpdate): void => {
  seq += 1;
  one.box(() => {
    one.seam.line.entries(madeValue(seq, 'box.update', update));
  });
};
const refuses = (one: OpenPage, code: string): void => {
  seq += 1;
  const { id } = one.seam.line.last('command.send').params as { id: string };
  one.box(() => {
    one.seam.line.entries(result(seq, { id, state: 'refused', code }));
  });
};
// The first is the one connected to, the second is Harbour.
const press = (one: OpenPage, at: number, name?: string): void => {
  const row = one.page.querySelectorAll<HTMLElement>('.box-row')[at];
  const buttons = [...(row?.nextElementSibling?.querySelectorAll('button') ?? [])];
  act(() => {
    (name === undefined ? row : buttons.find((it) => it.textContent === name))?.click();
  });
};
const section = (one: OpenPage, at: number): string =>
  one.page.querySelectorAll('.box-update')[at]?.textContent ?? '';
const asked = ({ seam }: OpenPage): unknown[] =>
  seam.line
    .asked('command.send')
    .map(({ params }) => params as { to: string; args: object })
    .map(({ to, args }) => [to, args]);

test('a box that is asleep is asked once it is awake', () => {
  const one = begin();
  one.box(() => {
    one.seam.line.live('boxes', { box: harbour, awake: false, last: 1 });
  });
  press(one, 1);
  expect(asked(one)).toEqual([]);
  one.box(() => {
    one.seam.line.live('boxes', { box: harbour, awake: true });
  });
  expect(asked(one)).toEqual([[harbour, { look: true }]]);
});

test('one with an update under way is not asked to look', () => {
  const one = begin();
  says(one, { state: 'loading', version: '3.1.0' });
  press(one, 0);
  expect(asked(one)).toEqual([]);
});

test('nothing is asked before it is known what the box has said', () => {
  const one = begin('values.list');
  press(one, 0);
  expect(asked(one)).toEqual([]);
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('values.list'), { entries: [], boxes: [] });
  });
  expect(asked(one)).toEqual([[workshop, { look: true }]]);
});

test('one that has refused to look is not asked again by itself', () => {
  const one = begin();
  press(one, 0);
  refuses(one, 'expired');
  press(one, 0);
  press(one, 0);
  expect(asked(one)).toHaveLength(1);
});

test('what was asked of one box is nothing of another', () => {
  const one = begin();
  one.box(() => {
    one.seam.line.live('boxes', { box: harbour, awake: true });
  });
  press(one, 0);
  refuses(one, 'not_allowed');
  expect(section(one, 0)).toContain('does not let you update it');
  expect(section(one, 1)).not.toContain('does not let you update it');
  expect(section(one, 1)).toContain(look);
  press(one, 1);
  expect(asked(one)).toEqual([
    [workshop, { look: true }],
    [harbour, { look: true }],
  ]);
});

test('what became of an earlier command goes with a new one', () => {
  const one = begin();
  press(one, 0);
  refuses(one, 'expired');
  expect(section(one, 0)).toContain('Not done');
  press(one, 0, look);
  expect(section(one, 0)).not.toContain('Not done');
  expect(one.parts.connection.commands.now()).toHaveLength(1);
});

test('it cannot be asked to look while it is busy', () => {
  const one = begin();
  says(one, { state: 'waiting', version: '3.1.0' });
  press(one, 0, look);
  expect(asked(one)).toEqual([]);
  press(one, 0, 'Update now, without waiting');
  expect(asked(one)).toEqual([[workshop, { now: true }]]);
});

test('one that is away is not told to stop waiting, as it may be long done with that', () => {
  const one = begin();
  seq += 1;
  const waiting = { state: 'waiting', version: '3.1.0' };
  const entry = JSON.parse(madeValue(seq, 'box.update', waiting)) as object;
  one.box(() => {
    one.seam.line.entries(JSON.stringify({ ...entry, log: `${harbour}.run1` }));
    one.seam.line.live('boxes', { box: harbour, awake: false, last: 1 });
  });
  expect(section(one, 1)).toContain('Version 3.1.0 is ready.');
  expect(section(one, 1)).not.toContain('Update now, without waiting');
  one.box(() => {
    one.seam.line.live('boxes', { box: harbour, awake: true });
  });
  expect(section(one, 1)).toContain('Update now, without waiting');
});
