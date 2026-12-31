import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { createRelayApp } from './create-relay-app.ts';
import { SettingError } from './setting-error.ts';

let parent: string;
let folder: string;

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), 'flux3-relay-'));
  folder = join(parent, 'dist');
  await mkdir(join(folder, 'assets'), { recursive: true });
  await writeFile(join(parent, 'secret.txt'), 'not for you');
  await writeFile(join(folder, 'index.html'), '<title>Flux</title>');
  await writeFile(join(folder, 'assets', 'index-abc.js'), 'export {};');
});

afterEach(async () => {
  await rm(parent, { recursive: true });
});

const get = async (path: string): Promise<Response> => createRelayApp(folder).request(path);

test('/healthz says it is up, which protocol it speaks and which build it is', async () => {
  const response = await get('/healthz');
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    ok: true,
    protocol: 3,
    version: '0.0.0-dev',
    commit: null,
  });
});

test('the page is asked for again each time, and its hashed files never', async () => {
  const page = await get('/');
  expect(await page.text()).toBe('<title>Flux</title>');
  expect(page.headers.get('content-type')).toContain('text/html');
  expect(page.headers.get('cache-control')).toBe('no-cache');
  const script = await get('/assets/index-abc.js');
  expect(await script.text()).toBe('export {};');
  expect(script.headers.get('content-type')).toContain('javascript');
  expect(script.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
});

test('an error says nothing about itself, also not to the log', async () => {
  const written = vi.spyOn(console, 'error').mockImplementation(() => {});
  const app = createRelayApp(folder);
  app.get('/v3/broken', () => {
    throw new TypeError(folder);
  });
  const response = await app.request('/v3/broken');
  expect(response.status).toBe(500);
  expect(await response.text()).toBe('Internal Server Error');
  expect(written).not.toHaveBeenCalled();
  written.mockRestore();
});

test('a place inside the app gets the page', async () => {
  const response = await get('/session/abc');
  expect(await response.text()).toBe('<title>Flux</title>');
  expect(response.headers.get('cache-control')).toBe('no-cache');
});

test.each(['', ' '])('a folder named %j is refused, or the whole disk would be served', (none) => {
  expect(() => createRelayApp(none)).toThrow(SettingError);
});

test('the folder stays the same one wherever the program goes', async () => {
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(parent);
  const app = createRelayApp('dist');
  cwd.mockRestore();
  expect(await (await app.request('/')).text()).toBe('<title>Flux</title>');
});

test.each([
  '/.env',
  '/%2eenv',
  '/.hidden/x.txt',
  '/assets/.hidden/x.txt',
  '/.hidden/place',
  '/%2Ehidden/place',
  '/a%2f.hidden/place',
  '/a%2F%2ehidden/place',
  '/a%5C.hidden/place',
])('%s is hidden, there or not', async (path) => {
  await mkdir(join(folder, '.hidden'));
  await writeFile(join(folder, '.hidden', 'x.txt'), 'not for you');
  await mkdir(join(folder, 'assets', '.hidden'));
  await writeFile(join(folder, 'assets', '.hidden', 'x.txt'), 'not for you');
  await writeFile(join(folder, '.env'), 'not for you');
  const response = await get(path);
  expect(response.status).toBe(404);
  expect(response.headers.get('content-security-policy')).toContain("default-src 'self'");
});

test.each([
  '/assets/index-old.js',
  '/assets/old',
  '/missing.png',
  '/v3/AAAAAAAAAAAAAAAAAAAAAA',
  '/..%2fsecret.txt',
  '/%2e%2e/secret.txt',
])('%s is not found, and that is not kept', async (path) => {
  const response = await get(path);
  expect(response.status).toBe(404);
  expect(response.headers.get('cache-control')).toBe('no-cache');
});

test.each(['/', '/assets/index-abc.js', '/healthz', '/missing.png'])(
  '%s carries the security headers',
  async (path) => {
    const { headers } = await get(path);
    expect(headers.get('content-security-policy')).toBe(
      "default-src 'self'; connect-src 'self' wss:; img-src 'self' data: blob:; " +
        "frame-src 'self' https:; object-src 'none'; base-uri 'none'; form-action 'none'; " +
        "frame-ancestors 'none'",
    );
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('referrer-policy')).toBe('no-referrer');
    expect(headers.get('cross-origin-opener-policy')).toBe('same-origin');
  },
);
