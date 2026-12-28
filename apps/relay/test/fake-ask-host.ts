import type { AskHost } from '../src/ask-host.ts';

// Stands in for the real proof where the test is not about it. A room's key starts with the
// room's name, and the right answer is always the same.
export const fakeAskHost: AskHost & { keyOf: (room: string) => string; rightProof: string } =
  Object.assign(
    (room: string, key: string) =>
      Promise.resolve(
        key.startsWith(room)
          ? {
              prove: `${'q'.repeat(42)}A`,
              check: (proof: string) => Promise.resolve(proof === fakeAskHost.rightProof),
            }
          : undefined,
      ),
    { keyOf: (room: string) => `${room.padEnd(42, 'k')}A`, rightProof: `${'p'.repeat(42)}A` },
  );
