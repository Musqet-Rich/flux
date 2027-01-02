// @vitest-environment happy-dom
import { act } from 'react';
import { expect, test } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { choosers } from '../../test/choosers.ts';
import { madeValue } from '../../test/made-value.ts';

const here = new Intl.DateTimeFormat().resolvedOptions().timeZone;
const elsewhere = 'Antarctica/Troll';
const quiet = { from: '23:00', to: '06:30', zone: elsewhere };

// `value`: what the network has set already.
const opened = (value: object = {}): OpenPage => {
  const one = openPage([], { settings: { page: 'notifications' } });
  one.box(() => {
    one.seam.line.entries(madeValue(3, 'setting', { name: 'notifications', value }));
  });
  return one;
};
const text = ({ page }: OpenPage): string =>
  page.querySelector('dialog:not(.new-menu)')?.textContent ?? '';
const field = ({ page }: OpenPage, label: string): HTMLInputElement => {
  const found = [...page.querySelectorAll('dialog:not(.new-menu) label')]
    .find((one) => one.textContent.startsWith(label))
    ?.querySelector('input');
  if (!found) throw new Error(`there is no field ${label}`);
  return found;
};
const tick = (one: OpenPage, label: string): void => {
  act(() => {
    field(one, label).click();
  });
};
const lastSet = ({ seam }: OpenPage): unknown => seam.line.last('value.set').params;

test('this device is turned on in a press, and off again', async () => {
  const one = opened();
  expect(one.parts.signUps.view.now().may).toBe('not-asked');
  expect(text(one)).toContain('the browser asks whether Flux may show them');
  one.click('Turn on');
  await one.settled();
  expect(text(one)).toContain('Turning on.');
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('push.key'), { key: 'k1', endpoint: null });
  });
  await one.settled();
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('push.target'), 'disk_full');
  });
  await one.settled();
  expect(text(one)).toContain('Not turned on:');
  one.click('Turn on');
  await one.settled();
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('push.key'), { key: 'k1', endpoint: null });
  });
  await one.settled();
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('push.target'), {});
  });
  await one.settled();
  expect(text(one)).toContain('This device gets notifications');
  one.click('Turn off');
  await one.settled();
  expect(one.seam.line.last('push.target').params).toEqual({ target: null });
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('push.target'), {});
  });
  await one.settled();
  expect(text(one)).toContain('This device gets no notifications.');
});

test('each sort is changed alone, and the rest is kept', () => {
  const one = opened({ done: true, quiet });
  expect([field(one, 'An agent needs me').checked, field(one, 'A turn ends').checked]).toEqual([
    true,
    false,
  ]);
  tick(one, 'A turn ends');
  // What is as shipped is kept as nothing.
  expect(lastSet(one)).toMatchObject({
    body: { value: { done: true, idle: true, 'needs-you': null, quiet } },
    stamp: 3,
  });
});

test('that work stops on a box has a switch of its own, which is on', () => {
  const one = opened({ 'needs-you': false });
  expect(field(one, 'Work stops on a box').checked).toBe(true);
  tick(one, 'Work stops on a box');
  expect(lastSet(one)).toMatchObject({
    body: { value: { 'needs-you': false, 'work-stops': false } },
  });
});

test('quiet hours begin with a night here, and end with nothing', () => {
  const one = opened();
  tick(one, 'Quiet hours');
  const night = { from: '22:00', to: '07:00', zone: here };
  expect(lastSet(one)).toMatchObject({ body: { value: { quiet: night } } });
  expect(text(one)).toContain(`By the clock in ${here}.`);
  tick(one, 'Quiet hours');
  expect(field(one, 'Quiet hours').checked).toBe(false);
});

test('quiet hours of another place say so, and can be moved here', () => {
  const one = opened({ quiet });
  expect(field(one, 'Quiet from').value).toBe('23:00');
  expect(text(one)).toContain(`By the clock in ${elsewhere}.`);
  one.click(`Use the clock in ${here}`);
  expect(lastSet(one)).toMatchObject({ body: { value: { quiet: { ...quiet, zone: here } } } });
});

test('everything can be muted for a while, and a time that is over is none', () => {
  const one = opened({ 'muted-until': 1000 });
  expect(choosers.now(one.page, 'Mute everything')).toBe('Not muted');
  choosers.choose(one.page, 'Mute everything', 'Mute until tomorrow');
  expect(choosers.now(one.page, 'Mute everything')).toContain('Muted, ends');
  choosers.choose(one.page, 'Mute everything', 'Not muted');
  expect(choosers.now(one.page, 'Mute everything')).toBe('Not muted');
});

test('from and until the same time is said to be never quiet', () => {
  const same = 'Both are the same time, so it is never quiet.';
  expect(text(opened({ quiet }))).not.toContain(same);
  expect(text(opened({ quiet: { ...quiet, to: quiet.from } }))).toContain(same);
});
