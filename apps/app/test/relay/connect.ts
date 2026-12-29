import { afterEach } from 'vitest';

import { Connection } from '../../src/connection/connection.ts';
import type { Seam } from '../../src/connection/seam.ts';

const connections: Connection[] = [];

afterEach(() => {
  for (const connection of connections.splice(0)) connection.close();
});

// The app's side as the page has it, closed after the test. Not a test itself.
export const connect = (seam: Seam): Connection => {
  const connection = new Connection(seam, { version: '3.0.0' });
  connections.push(connection);
  return connection;
};
