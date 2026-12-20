import { expect, test } from 'vitest';

import { prTools } from './pr-tools.ts';

// flux_pr's MCP side: how a PR is named, and what goes to the daemon.

const calls: Record<string, unknown>[] = [];
const control = (reply: unknown) => (request: Record<string, unknown>) => {
  calls.push(request);
  return Promise.resolve(reply);
};
const pending = { repo: 'o/r', number: 7, outcome: 'pending', sighting: null };

test('lists flux_pr alone, needing a PR', () => {
  expect(prTools.names).toEqual(['flux_pr']);
  for (const tool of prTools.definitions) expect(tool.inputSchema.required).toContain('pr');
});

test('a PR is its URL or owner/name#number, spaces around it ignored', async () => {
  calls.length = 0;
  const call = prTools.call(control(pending), 's1');
  const named = ['https://github.com/o/r/pull/7', ' https://github.com/o/r/pull/7/ ', 'o/r#7'];
  await Promise.all(named.map((pr) => call('flux_pr', { pr })));
  expect(calls).toEqual(
    Array.from({ length: 3 }, () => ({ type: 'pr.status', session: 's1', repo: 'o/r', number: 7 })),
  );
  const unnamed = ['https://github.com/o/r', 'o/r', '#7', 'o/r/x#7', 7, undefined];
  await Promise.all(
    unnamed.map((pr) =>
      expect(call('flux_pr', { pr })).rejects.toThrow('pr must be a pull request URL'),
    ),
  );
});

const status = (reply: unknown) => prTools.call(control(reply), 's1')('flux_pr', { pr: 'o/r#7' });

test('an answer not in the daemon’s shape is an error, not a guess', async () => {
  await expect(status({})).rejects.toThrow('unreadable PR answer');
  await expect(status({ ...pending, sighting: 'x' })).rejects.toThrow('unreadable PR answer');
  await expect(status(null)).rejects.toThrow('unreadable PR answer');
  // An outcome a newer daemon added, which this build cannot word.
  await expect(status({ ...pending, outcome: 'later' })).rejects.toThrow('unreadable PR answer');
});
