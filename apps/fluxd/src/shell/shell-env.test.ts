import { expect, test } from 'vitest';

import { shellEnv } from './shell-env.ts';

test('a command has what the person has, nothing of Flux, and is told to use colours', () => {
  const env = { PATH: '/bin', FLUXD_REPOS: '/x', FLUX_KEY: 'x', fluxd: 'x', FORCE_COLOR: '0' };
  expect(shellEnv(env)).toEqual({ PATH: '/bin', FORCE_COLOR: '1' });
});
