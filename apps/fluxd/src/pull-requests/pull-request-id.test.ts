import { expect, test } from 'vitest';

import { pullRequestId } from './pull-request-id.ts';

test.each([
  ['https://github.com/team/web/pull/12', 'github.com/team/web#12'],
  ['https://github.com/team/web/pull/12/', 'github.com/team/web#12'],
  ['https://github.com/Team-1/a.b_c-d/pull/2147483647', 'github.com/Team-1/a.b_c-d#2147483647'],
  ['https://github.com/team/.github/pull/1', 'github.com/team/.github#1'],
])('%s is one', (address, id) => {
  expect(pullRequestId.of(address)).toBe(id);
  expect(pullRequestId.of(`https://${id.replace('#', '/pull/')}`)).toBe(id);
});

test.each([
  ['another host', 'https://example.com/team/web/pull/12'],
  ['one that only begins like it', 'https://github.com.example.com/team/web/pull/12'],
  ['a name before the host', 'https://someone@github.com/team/web/pull/12'],
  ['no encryption', 'http://github.com/team/web/pull/12'],
  ['something else there', 'https://github.com/team/web/issues/12'],
  ['a part of it', 'https://github.com/team/web/pull/12/files'],
  ['something behind it', 'https://github.com/team/web/pull/12?x=1'],
  ['a line behind it', 'https://github.com/team/web/pull/12\n'],
  ['something before it', 'see https://github.com/team/web/pull/12'],
  ['no number', 'https://github.com/team/web/pull/0'],
  ['a number that GitHub does not take', 'https://github.com/team/web/pull/2147483648'],
  ['a way up as the name', 'https://github.com/team/../pull/12'],
  ['what would end the name in a question', 'https://github.com/team/we"b/pull/12'],
  ['nothing', ''],
])('%s is none', (_, address) => {
  expect(pullRequestId.of(address)).toBeUndefined();
});

test('its parts are read from the id, and from nothing else', () => {
  const parts = { owner: 'team', name: 'web', number: 12 };
  expect(pullRequestId.parts('github.com/team/web#12')).toEqual(parts);
  expect(pullRequestId.parts('example.com/team/web#12')).toBeUndefined();
  expect(pullRequestId.parts('github.com/team/..#12')).toBeUndefined();
  expect(pullRequestId.parts('github.com/team/web#12") { x }')).toBeUndefined();
});

test('large and small letters make no other one', () => {
  expect(pullRequestId.isSame('github.com/Team/Web#1', 'github.com/team/web#1')).toBe(true);
  expect(pullRequestId.isSame('github.com/team/web#1', 'github.com/team/web#11')).toBe(false);
});

test.each([
  ['https://github.com/team/web/pull/12'],
  ['https://github.com/team/web/pull/12/files'],
  ['https://github.com/team/web/pull/12?tab=checks#part'],
  ['github.com/team/web#12'],
  ['team/web#12'],
  ['12'],
  ['#12'],
])('an agent may call it %s', (text) => {
  expect(pullRequestId.named(text, 'github.com/team/web')).toBe('github.com/team/web#12');
});

test.each([
  ['a number alone without a repo', '12', undefined],
  ['a number alone in a repo that is elsewhere', '12', 'example.invalid/team/web'],
  ['an address elsewhere', 'https://example.invalid/team/web/pull/12', 'github.com/team/web'],
  ['a branch', 'topic', 'github.com/team/web'],
  ['more than one line', 'team/web#12\nx', 'github.com/team/web'],
  ['nothing', '', 'github.com/team/web'],
])('%s names none', (_, text, repo) => {
  expect(pullRequestId.named(text, repo)).toBeUndefined();
});
