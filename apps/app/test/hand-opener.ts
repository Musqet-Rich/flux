// Opens the app as a page does, with what the test can look at. Not a test itself.
import { onTestFinished } from 'vitest';

import { Connection } from '../src/connection/connection.ts';
import type { Watchable } from '../src/connection/watched.ts';
import { watched } from '../src/connection/watched.ts';
import { appParts } from '../src/page/app-parts.ts';
import { screenOf } from '../src/page/screen-of.ts';
import type { StartOptions } from '../src/start/app-start.ts';
import { HandServed } from './hand-served.ts';
import { HandPush } from './hand-push.ts';

export interface HandOpener {
  // Each connection the app had, in order.
  connections: Connection[];
  // The browser's part of the notifications, and what the person wants of them.
  push: HandPush;
  wish: Watchable<string | null>;
  open: StartOptions['open'];
}

export const handOpener = (): HandOpener => {
  const connections: Connection[] = [];
  const [push, wish] = [new HandPush(), watched<string | null>(null)];
  onTestFinished(() => {
    for (const connection of connections) connection.close();
  });
  return {
    connections,
    push,
    wish,
    open: (seam) => {
      const connection = new Connection(seam, { version: '3.0.0' });
      connections.push(connection);
      return appParts(
        connection,
        { ...screenOf(window), push: { browser: push, wish }, served: new HandServed() },
        seam,
      );
    },
  };
};
