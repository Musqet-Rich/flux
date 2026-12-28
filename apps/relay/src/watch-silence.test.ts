import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { WebSocket } from 'ws';

import type { SilenceWatch } from './watch-silence.ts';
import { watchSilence } from './watch-silence.ts';

// The clock is moved by hand. That real clients answer is in accept-socket.test.ts.

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const watched = (): {
  socket: EventEmitter & { isPaused: boolean; isWaiting: boolean };
  got: string[];
  watch: SilenceWatch;
} => {
  const got: string[] = [];
  // `ws` has `on`, like this one.
  // oxlint-disable-next-line unicorn/prefer-event-target
  const socket = Object.assign(new EventEmitter(), {
    isPaused: false,
    isWaiting: false,
    ping: () => got.push('ping'),
    terminate: () => got.push('terminate'),
  });
  const watch = watchSilence(socket as unknown as WebSocket, () => socket.isWaiting, {
    pingMs: 30,
    silentMs: 75,
  });
  return { socket, got, watch };
};

test('silence ends a connection, and pings go out until then', () => {
  const { got } = watched();
  vi.advanceTimersByTime(74);
  expect(got).toEqual(['ping', 'ping']);
  vi.advanceTimersByTime(1);
  expect(got).toEqual(['ping', 'ping', 'terminate']);
});

test.each(['pong', 'message'])('a %s is a sign of life', (sign) => {
  const { socket, got } = watched();
  vi.advanceTimersByTime(74);
  socket.emit(sign);
  vi.advanceTimersByTime(74);
  expect(got).not.toContain('terminate');
  vi.advanceTimersByTime(1);
  expect(got).toContain('terminate');
});

test('one that is not being read from is not silent', () => {
  const { socket, got } = watched();
  socket.isPaused = true;
  vi.advanceTimersByTime(80);
  socket.isPaused = false;
  vi.advanceTimersByTime(69);
  expect(got).not.toContain('terminate');
  vi.advanceTimersByTime(1);
  expect(got).toContain('terminate');
});

test('while something waits for it, only taking that is a sign of life', () => {
  const { socket, got, watch } = watched();
  socket.isWaiting = true;
  vi.advanceTimersByTime(70);
  watch.onLeft();
  vi.advanceTimersByTime(70);
  expect(got).not.toContain('terminate');
  socket.emit('message');
  socket.emit('pong');
  vi.advanceTimersByTime(5);
  expect(got).toContain('terminate');
});

test('one that takes nothing is closed, also while it is not being read from', () => {
  const { socket, got } = watched();
  socket.isPaused = true;
  socket.isWaiting = true;
  vi.advanceTimersByTime(75);
  expect(got).toContain('terminate');
});

test('nothing is left running once it has closed', () => {
  const { socket } = watched();
  socket.emit('close');
  expect(vi.getTimerCount()).toBe(0);
});
