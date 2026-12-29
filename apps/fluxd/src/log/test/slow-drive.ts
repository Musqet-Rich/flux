import { vi } from 'vitest';

// For every test that works with files of the log. On a busy machine each write to the drive can take
// some milliseconds, and a commit much more, so a test that does little can take 20 seconds. The
// limit is only there to end one that hangs. A test that is about speed measures the time of the
// processor.
export const slowDrive = (): void => {
  vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
};
