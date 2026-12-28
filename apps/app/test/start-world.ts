// A page in a release build, a box that is pairing and a relay. Not a test itself.
import { pairingLink } from '@flux/protocol';
import { onTestFinished, vi } from 'vitest';

import { Connection } from '../src/connection/connection.ts';
import { appParts } from '../src/page/app-parts.ts';
import { screenOf } from '../src/page/screen-of.ts';
import { takeLink } from '../src/pair/take-link.ts';
import type { StartState } from '../src/start/app-start.ts';
import { AppStart } from '../src/start/app-start.ts';
import type { HandPage } from './hand-page.ts';
import { handPage } from './hand-page.ts';
import type { PairingWorld } from './pairing-world.ts';
import { pairingAt, pairingWorld } from './pairing-world.ts';
import { reached } from './reached.ts';

export interface StartWorld extends PairingWorld {
  // Each connection the app had, in order.
  connections: Connection[];
  // Opens the page at this address, or without one at its start.
  visit: (href?: string) => { page: HandPage; start: AppStart };
  // The text of a new pairing link.
  newLink: () => string;
}

export const startAt = async <K extends StartState['is']>(
  start: AppStart,
  is: K,
): Promise<Extract<StartState, { is: K }>> => {
  await reached(start, (state) => state.is === is);
  const now = start.now();
  const isIt = (state: StartState): state is Extract<StartState, { is: K }> => state.is === is;
  if (!isIt(now)) throw new Error(`the page is at ${now.is}`);
  return now;
};

export const startWorld = async (): Promise<StartWorld> => {
  const made = await pairingWorld();
  // happy-dom has none.
  vi.stubGlobal('visualViewport', null);
  const { shelf, trial } = made;
  const connections: Connection[] = [];
  onTestFinished(() => {
    for (const connection of connections) connection.close();
  });
  return {
    ...made,
    connections,
    newLink: () => pairingLink.write(made.link()),
    visit: (href = 'https://relay.invalid/') => {
      const page = handPage(href);
      const start = new AppStart({
        page,
        link: takeLink(page),
        shelf,
        trial,
        name: 'Phone 123456',
        open: (seam) => {
          const connection = new Connection(seam, { version: '3.0.0' });
          connections.push(connection);
          return appParts(connection, screenOf(window), seam.trouble);
        },
      });
      return { page, start };
    },
  };
};

// A page of a browser that has just been paired.
export const pairedStart = async (): Promise<StartWorld & { page: HandPage; start: AppStart }> => {
  const made = await startWorld();
  const { page, start } = made.visit(made.newLink());
  const { pairing } = await startAt(start, 'pairing');
  await pairingAt(pairing, 'digits');
  await made.approve();
  await startAt(start, 'ready');
  return { ...made, page, start };
};
