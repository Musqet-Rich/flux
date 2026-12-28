import { vi } from 'vitest';

// Makes the relay's timers run only when the test moves them. Its sockets stay real. A busy
// machine that stands still for a moment would otherwise look like silence. The test file has to go
// back to real timers after each test, or the relay cannot stop.
export const handTime = (): void => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
};
