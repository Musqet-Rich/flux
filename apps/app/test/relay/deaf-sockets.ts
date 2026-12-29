// The browser's sockets, on a network that can lose what comes in. Not a test itself.
import { onTestFinished, vi } from 'vitest';

export interface DeafSockets {
  // From now on nothing that is sent to the page arrives, or all of it again.
  isDeaf: boolean;
}

export const deafSockets = (): DeafSockets => {
  const network: DeafSockets = { isDeaf: false };
  const { WebSocket: Real } = globalThis;
  vi.stubGlobal(
    'WebSocket',
    class extends Real {
      constructor(url: string) {
        super(url);
        // Before anybody else listens.
        this.addEventListener('message', (event) => {
          if (network.isDeaf) event.stopImmediatePropagation();
        });
      }
    },
  );
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  return network;
};
