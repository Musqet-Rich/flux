import { buildStamp, protocolVersion } from '@flux/protocol';
import { serveStatic } from '@hono/node-server/serve-static';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { resolve } from 'node:path';

import { SettingError } from './setting-error.ts';

// What a browser may do in the app's page, and in a page that shows it. Whoever gets a script to
// run there acts as the operator (3-security, 2.5), so only our own files run.
const contentPolicy = [
  "default-src 'self'",
  // Any relay, not only this one: the setting `relays` may name several.
  "connect-src 'self' wss:",
  // The app makes pictures itself, such as a QR code and attachments that came sealed.
  "img-src 'self' data: blob:",
  // For the Preview tab, which shows the operator's own pages (3-security, 3.7).
  "frame-src 'self' https:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = {
  'Content-Security-Policy': contentPolicy,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

// The build puts a hash of its content in the name of every file in this folder.
const hashed = '/assets/';

// Everything else is asked for again each time, so a new release of the app is seen at once.
const caching = (c: Context): string =>
  c.res.ok && c.req.path.startsWith(hashed) ? 'public, max-age=31536000, immutable' : 'no-cache';

// Whether a path is a place inside the app, which the app itself finds. A file that is not there
// is none: an old page that asks for a script must not get a page.
const isPlace = (path: string): boolean =>
  !path.startsWith(hashed) && !path.startsWith('/v3/') && !/\.[^/]*$/u.test(path);

// Whether a part of a path begins with a dot, encoded forms too: Hono has decoded all of
// them but the slash. The build makes no such file, so one that is there was not meant for anybody,
// such as `.env`.
const isHidden = (path: string): boolean => /(?:[/\\]|%2f)\./iu.test(path);

// What the relay answers over plain HTTP: whether it is up and which build it is, and the built app
// from a folder.
export const createRelayApp = (folder: string): Hono => {
  // Without a folder the files would be looked for from the root of the disk.
  if (folder.trim() === '') throw new SettingError('the folder of the app', 'named');
  const root = resolve(folder);
  const app = new Hono();
  app.use(async (c, next) => {
    await next();
    for (const [name, value] of Object.entries(securityHeaders)) c.header(name, value);
    c.header('Cache-Control', caching(c));
  });
  // Hono would write the error to the log, and it may hold a path.
  app.onError((_error, c) => c.text('Internal Server Error', 500));
  app.use((c, next) => (isHidden(c.req.path) ? Promise.resolve(c.notFound()) : next()));
  app.get('/healthz', (c) => c.json({ ok: true, protocol: protocolVersion, ...buildStamp }));
  app.get('*', serveStatic({ root }));
  const page = serveStatic({ root, path: 'index.html' });
  app.get('*', (c, next) => (isPlace(c.req.path) ? page(c, next) : next()));
  return app;
};
