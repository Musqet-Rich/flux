// @vitest-environment happy-dom
import { expect, test } from 'vitest';

import { detailsPage } from '../../test/details-page.ts';
import type { DetailsPage } from '../../test/details-page.ts';
import { result } from '../../test/hand-line.ts';
import { idOf } from '../../test/made-row.ts';

const server = { id: 'b1', title: 'pnpm dev', sort: 'command' };
const tests = { id: 'b2', title: 'pnpm test', sort: null };
const helper = { id: 'a1', title: 'Look for old links', sort: 'agent' };
const background = [server, helper, tests];

const says = (one: DetailsPage, state: string, code: string | null = null): void => {
  const { id } = one.sent();
  one.box(() => {
    one.seam.line.entries(result(50, { id, state, code }));
  });
};
const stops = ({ seam }: DetailsPage): number => seam.line.asked('command.send').length;
const open = (...options: Parameters<typeof detailsPage>): DetailsPage => {
  const one = detailsPage({ background, ...options[0] }, options[1]);
  one.click('Processes2');
  return one;
};

test('what is left running is folded with its number, and each has a title and since when', () => {
  const one = detailsPage({ background });
  expect(one.button('Subagents1').getAttribute('aria-expanded')).toBe('false');
  expect(one.text()).not.toContain('pnpm dev');
  one.click('Processes2');
  expect(one.text()).toContain('pnpm dev');
  expect(one.text()).toContain('pnpm test');
  expect(one.text()).not.toContain('Look for old links');
  expect(one.page.querySelectorAll('.work .dot.run[aria-hidden="true"]')).toHaveLength(2);
  const since = one.parts.clock.now() - 5 * 60_000;
  one.goesOn({ background: [{ ...server, since }] });
  expect(one.text()).toContain('Started 5m ago');
  expect(one.text()).not.toContain('Subagents');
  one.goesOn({ background: null });
  expect(one.text()).not.toContain('Processes');
});

test('a stop names what it stops, and a second press sends nothing', () => {
  const one = open();
  one.click('Stop pnpm test');
  expect(one.sent()).toMatchObject({ name: 'task.stop', to: idOf('one'), args: { task: 'b2' } });
  expect(one.text()).toContain('Being stopped.');
  expect(one.button('Stop pnpm test').getAttribute('aria-disabled')).toBe('true');
  expect(one.button('Stop pnpm dev').getAttribute('aria-disabled')).toBe('false');
  one.click('Stop pnpm test');
  expect(stops(one)).toBe(1);
});

test('when it has stopped its row goes, and the next takes the focus, or in the end the title', () => {
  const one = open();
  one.button('Stop pnpm dev').focus();
  one.click('Stop pnpm dev');
  one.goesOn({ background: [helper, tests] });
  says(one, 'done');
  expect(document.activeElement?.textContent).toContain('pnpm test');
  one.button('Stop pnpm test').focus();
  one.goesOn({ background: [helper] });
  expect(document.activeElement?.textContent).toBe('one');
});

test('one that had ended already is told so, also in the chat once its row is gone', () => {
  const one = open();
  one.click('Stop pnpm dev');
  says(one, 'refused', 'not_possible');
  const words = 'What ran in the background had ended already, so there was nothing to stop.';
  expect(one.text()).toContain(words);
  one.goesOn({ background: null });
  expect(one.text()).not.toContain(words);
  expect(one.page.querySelector('main')?.textContent).toContain(words);
});

test('a box that is too old says so, and it can be tried again', () => {
  const one = open();
  one.click('Stop pnpm dev');
  says(one, 'refused', 'unsupported');
  expect(one.text()).toContain('was not stopped: its box is too old for this.');
  one.click('Stop pnpm dev');
  expect(stops(one)).toBe(2);
  expect(one.text()).toContain('Being stopped.');
});

test('a box that sleeps stops it if it wakes in time', () => {
  const one = open({}, { isAwake: false });
  one.click('Stop pnpm dev');
  expect(one.text()).toContain('It is stopped if its box wakes within 10 minutes.');
});

test('without a connection it waits with the page', () => {
  const one = open();
  one.box(() => {
    one.seam.line.events.closed();
  });
  one.click('Stop pnpm dev');
  expect(one.text()).toContain(
    'Keep this page open: it is stopped if there is one within 10 minutes.',
  );
});
