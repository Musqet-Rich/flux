import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { mcpProgress } from './mcp-progress.ts';

// The progress heartbeat that keeps a long tool call inside the MCP client's idle timeout.

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const collect =
  (lines: string[]) =>
  (line: string): void => {
    lines.push(line);
  };

const progress = (progressToken: string | number, n: number): string =>
  `${JSON.stringify({
    jsonrpc: '2.0',
    method: 'notifications/progress',
    params: { progressToken, progress: n },
  })}\n`;

test('a call with a token ticks once a minute, counting up, until it settles', () => {
  const lines: string[] = [];
  const stop = mcpProgress.start(
    { name: 'flux_pr_wait', _meta: { progressToken: 'tok' } },
    collect(lines),
    new AbortController().signal,
  );
  vi.advanceTimersByTime(59_999);
  expect(lines).toEqual([]);
  vi.advanceTimersByTime(120_001);
  expect(lines).toEqual([progress('tok', 1), progress('tok', 2), progress('tok', 3)]);
  stop();
  stop();
  vi.advanceTimersByTime(600_000);
  expect(lines).toHaveLength(3);
});

test('a numeric token is sent as a number, and a cancel stops the ticks', () => {
  const lines: string[] = [];
  const abort = new AbortController();
  mcpProgress.start({ _meta: { progressToken: 7 } }, collect(lines), abort.signal);
  vi.advanceTimersByTime(60_000);
  abort.abort();
  vi.advanceTimersByTime(600_000);
  expect(lines).toEqual([progress(7, 1)]);
});

test('a call naming no token, or a token of another kind, gets nothing', () => {
  const lines: string[] = [];
  const write = collect(lines);
  const { signal } = new AbortController();
  const stops = [
    {},
    { _meta: 'tok' },
    { _meta: {} },
    { _meta: { progressToken: null } },
    { _meta: { progressToken: { id: 1 } } },
  ].map((params) => mcpProgress.start(params, write, signal));
  vi.advanceTimersByTime(600_000);
  stops.forEach((stop) => {
    stop();
  });
  expect(lines).toEqual([]);
});
