import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

test('sources that run without a build say that they are no release', async () => {
  const { buildStamp } = await import('./build-stamp.ts');
  expect(buildStamp).toEqual({ version: '0.0.0-dev', commit: null });
});

test('a build says what was put into it', async () => {
  const made = { version: '3.0.0-rc.1', commit: 'a'.repeat(40) };
  vi.stubGlobal('FLUX_BUILD', made);
  const { buildStamp } = await import('./build-stamp.ts');
  expect(buildStamp).toEqual(made);
});
