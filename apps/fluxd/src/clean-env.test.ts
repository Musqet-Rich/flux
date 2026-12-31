import { expect, test } from 'vitest';

import { cleanEnv } from './clean-env.ts';

test('parts of the PATH that depend on the folder are left out, as it can be that of a repo', () => {
  const env = { PATH: '.:/a::bin:/b c:./x', HOME: '.', NONE: undefined };
  expect(cleanEnv(env)).toStrictEqual({ PATH: '/a:/b c', HOME: '.' });
});

test.each(['', '.', ':', 'bin:./x'])(
  'if %j is all of it, the programs of the system are left, as an empty one means the folder too',
  (PATH) => {
    expect(cleanEnv({ PATH })).toEqual({ PATH: '/usr/bin:/bin' });
  },
);

test('the same if there is none, as some shells then look in the folder too', () => {
  const PATH = '/usr/bin:/bin';
  expect(cleanEnv({ HOME: '/x' })).toEqual({ HOME: '/x', PATH });
  expect(cleanEnv({ PATH: undefined })).toEqual({ PATH });
});
