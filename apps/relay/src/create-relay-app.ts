import { protocolVersion } from '@flux/protocol';
import { Hono } from 'hono';

// What the relay answers over plain HTTP.
export const createRelayApp = (): Hono => {
  const app = new Hono();
  app.get('/healthz', (c) => c.json({ ok: true, protocol: protocolVersion }));
  return app;
};
