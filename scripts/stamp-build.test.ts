import { expect, test } from 'vitest';

import { BuildError } from './build-error.ts';
import { stampBuild } from './stamp-build.ts';

const commit = 'a'.repeat(40);
const read = (env: NodeJS.ProcessEnv, version?: string): unknown =>
  JSON.parse(stampBuild(env, version).FLUX_BUILD);

test('a release has the version as it stands and its commit', () => {
  expect(read({ FLUX3_RELEASE_COMMIT: commit }, '3.0.0-rc.1')).toEqual({
    version: '3.0.0-rc.1',
    commit,
  });
});

test.each(['3.0.0-rc.1', '3.0.0-dev.0', '3.0.0'])('any other build of %s says so', (version) => {
  const stamp = { version: '3.0.0-dev', commit: null };
  expect(read({}, version)).toEqual(stamp);
  expect(read({ FLUX3_RELEASE_COMMIT: '' }, version)).toEqual(stamp);
});

test('the version is that of the repository', () => {
  expect(read({})).toMatchObject({ version: expect.stringMatching(/^\d+\.\d+\.\d+-dev$/u) });
});

test.each(['v3', commit.slice(1), `${commit}a`, commit.toUpperCase()])(
  'no build is made from %s, which is no full id of a commit',
  (other) => {
    expect(() => stampBuild({ FLUX3_RELEASE_COMMIT: other })).toThrow(BuildError);
  },
);
