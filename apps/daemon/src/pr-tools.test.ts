import { expect, test } from 'vitest';

import { prTools } from './pr-tools.ts';

// The PR tools' MCP side: how a PR is named, and what goes to the daemon.

const calls: Record<string, unknown>[] = [];
const control = (reply: unknown) => (request: Record<string, unknown>) => {
  calls.push(request);
  return Promise.resolve(reply);
};
const pending = { repo: 'o/r', number: 7, outcome: 'pending', sighting: null };

test('lists both tools, each needing a PR', () => {
  expect(prTools.names).toEqual(['flux_pr_status', 'flux_pr_wait']);
  for (const tool of prTools.definitions) expect(tool.inputSchema.required).toContain('pr');
});

test('a PR is its URL or owner/name#number, spaces around it ignored', async () => {
  calls.length = 0;
  const call = prTools.call(control(pending), 's1');
  const named = ['https://github.com/o/r/pull/7', ' https://github.com/o/r/pull/7/ ', 'o/r#7'];
  await Promise.all(named.map((pr) => call('flux_pr_status', { pr })));
  expect(calls).toEqual(
    Array.from({ length: 3 }, () => ({ type: 'pr.status', session: 's1', repo: 'o/r', number: 7 })),
  );
  const unnamed = ['https://github.com/o/r', 'o/r', '#7', 'o/r/x#7', 7, undefined];
  await Promise.all(
    unnamed.map((pr) =>
      expect(call('flux_pr_status', { pr })).rejects.toThrow('pr must be a pull request URL'),
    ),
  );
});

test('a wait carries until, a sha and a timeout in whole minutes, 25 by default', async () => {
  calls.length = 0;
  const call = prTools.call(control({ ...pending, outcome: 'timeout' }), 's1');
  await call('flux_pr_wait', { pr: 'o/r#7', until: 'review', sha: ' ' });
  await call('flux_pr_wait', { pr: 'o/r#7', until: 'clean', sha: ' abcd123 ', timeoutMinutes: 5 });
  expect(calls).toEqual([
    {
      type: 'pr.wait',
      session: 's1',
      repo: 'o/r',
      number: 7,
      until: 'review',
      timeoutMs: 1_500_000,
    },
    {
      type: 'pr.wait',
      session: 's1',
      repo: 'o/r',
      number: 7,
      until: 'clean',
      sha: 'abcd123',
      timeoutMs: 300_000,
    },
  ]);
  await expect(call('flux_pr_wait', { pr: 'o/r#7' })).rejects.toThrow('until must be one of');
  const base = { pr: 'o/r#7', until: 'checks' };
  await Promise.all(
    ['HEAD', 'main', 'abcdef', 12, 'g123456'].map((sha) =>
      expect(call('flux_pr_wait', { ...base, sha })).rejects.toThrow('sha must be a commit hash'),
    ),
  );
  await Promise.all(
    [0, 0.5, '10', -1].map((timeoutMinutes) =>
      expect(call('flux_pr_wait', { ...base, timeoutMinutes })).rejects.toThrow(
        'timeoutMinutes must be a whole number from 1 to 25',
      ),
    ),
  );
  expect(calls).toHaveLength(2);
});

const status = (reply: unknown) =>
  prTools.call(control(reply), 's1')('flux_pr_status', { pr: 'o/r#7' });

// Friction F8: a full SHA-1 hash is taken; a SHA-256 one can never be a GitHub head, and says so.
test('a wait takes a full 40-digit hash and refuses a 64-digit one, saying why', async () => {
  const sent: Record<string, unknown>[] = [];
  const daemon = (request: Record<string, unknown>) => {
    sent.push(request);
    return Promise.resolve(pending);
  };
  const call = prTools.call(daemon, 's1');
  const base = { pr: 'o/r#7', until: 'checks' };
  await call('flux_pr_wait', { ...base, sha: 'a'.repeat(40) });
  await expect(call('flux_pr_wait', { ...base, sha: 'a'.repeat(64) })).rejects.toThrow(
    "sha has 64 hex digits, but GitHub names commits by 40-digit SHA-1 hashes, so it can't",
  );
  expect(sent).toMatchObject([{ sha: 'a'.repeat(40) }]);
});

test('an answer not in the daemon’s shape is an error, not a guess', async () => {
  await expect(status({})).rejects.toThrow('unreadable PR answer');
  await expect(status({ ...pending, sighting: 'x' })).rejects.toThrow('unreadable PR answer');
  await expect(status(null)).rejects.toThrow('unreadable PR answer');
  // An outcome a newer daemon added, which this build cannot word.
  await expect(status({ ...pending, outcome: 'later' })).rejects.toThrow('unreadable PR answer');
});

// ADR 0058: a background wait returns at once, for up to a day; a blocking one stops at 25 minutes.
test('a background wait goes to the daemon as such and says what it watches and until when', async () => {
  const sent: Record<string, unknown>[] = [];
  const daemon = (request: Record<string, unknown>) => {
    sent.push(request);
    return Promise.resolve({ deadline: '2026-12-06T20:00:00.000Z', replaced: true });
  };
  const call = prTools.call(daemon, 's1');
  const base = { pr: 'o/r#7', until: 'merged', background: true };
  expect(await call('flux_pr_wait', { ...base, timeoutMinutes: 1440 })).toBe(
    'Waiting in the background on o/r#7 until it merges, giving up at 2026-12-06T20:00:00.000Z.' +
      ' This replaces your earlier wait on it.\n' +
      'You can end your turn now. When the wait ends, however it ends, the daemon sends you a ' +
      'message starting "Background wait on o/r#7 ended:", which starts a turn if you are idle.',
  );
  expect(sent).toMatchObject([
    { type: 'pr.wait', until: 'merged', timeoutMs: 1440 * 60_000, background: true },
  ]);
  calls.length = 0;
  const blocking = prTools.call(control({ ...pending, outcome: 'timeout' }), 's1');
  await blocking('flux_pr_wait', { ...base, background: false, timeoutMinutes: 25 });
  expect(calls).toEqual([
    {
      type: 'pr.wait',
      session: 's1',
      repo: 'o/r',
      number: 7,
      until: 'merged',
      timeoutMs: 1_500_000,
    },
  ]);
  await expect(call('flux_pr_wait', { ...base, timeoutMinutes: 1441 })).rejects.toThrow(
    'timeoutMinutes must be a whole number from 1 to 1440',
  );
  await expect(call('flux_pr_wait', { ...base, background: 'yes' })).rejects.toThrow(
    'background must be true or false',
  );
  await expect(
    call('flux_pr_wait', { ...base, background: false, timeoutMinutes: 26 }),
  ).rejects.toThrow(
    'timeoutMinutes is at most 25 for a wait that blocks your turn, since a wait that blocks ' +
      "your turn longer can be cut off by the agent's MCP client; pass `background: true`",
  );
  expect(sent).toHaveLength(1);
});
