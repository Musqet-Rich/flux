// @vitest-environment happy-dom
import type { PullRequest } from '@flux/protocol';
import { expect, test } from 'vitest';

import { detailsPage } from '../../test/details-page.ts';
import type { DetailsPage } from '../../test/details-page.ts';

const repo = { remote: 'github.com/team/web' };
const made = (number: number, more: Partial<PullRequest> = {}): PullRequest => ({
  id: `github.com/team/web#${String(number)}`,
  state: 'open',
  waits: true,
  title: `Change ${String(number)}`,
  checks: 'passed',
  review: null,
  ...more,
});
const all = ({ page }: DetailsPage, what: string): Element[] => [
  ...page.querySelectorAll(`.prs ${what}`),
];

test('a number is a link of its own, and a title is text and nothing else', () => {
  const title = '<b>Round</b> [once](https://example.com)';
  const one = detailsPage({ repo, pullRequests: [made(12, { title })] });
  const links = all(one, 'a');
  expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
    ['#12', 'https://github.com/team/web/pull/12'],
  ]);
  expect(one.text()).toContain(title);
  expect(one.text()).toContain('Open. Checks passed.');
});

test('one of another host is named without a link', () => {
  const id = 'git.example.com/team/web#7';
  const one = detailsPage({ repo, pullRequests: [made(7, { id })] });
  expect(one.details()?.querySelector('.prs a')).toBeNull();
  expect(one.text()).toContain('#7 Change 7');
});

test('while its box sleeps they are still there, and may be out of date', () => {
  const one = detailsPage({ repo, pullRequests: [made(12)] }, { isAwake: false });
  expect(one.text()).toContain('Change 12');
  expect(one.text()).toContain('This may be out of date: its box is asleep.');
});

test('of many the first five are shown, until the rest is asked for', () => {
  const pullRequests = [1, 2, 3, 4, 5, 6, 7].map((number) => made(number));
  const one = detailsPage({ repo, pullRequests });
  const count = (): number => all(one, 'li').length;
  expect(count()).toBe(5);
  one.click('Show all 7');
  expect(count()).toBe(7);
  one.click('Show fewer');
  expect(count()).toBe(5);
});

test('without one it says so in a repo, and has no line elsewhere', () => {
  const one = detailsPage({ repo });
  expect(one.text()).toContain('Pull requestNone yet');
  one.goesOn({ folder: '/work' });
  expect(one.text()).not.toContain('Pull request');
});
