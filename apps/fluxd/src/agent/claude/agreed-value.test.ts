import { expect, test } from 'vitest';

import { boxOf } from '../../../test/fake-program.ts';
import { personAndRepo } from '../../../test/person-and-repo.ts';
import { SignInChangedError } from '../sign-in-changed-error.ts';
import { agreedValue } from './agreed-value.ts';

const name = 'ANTHROPIC_API_KEY';
const box = boxOf();

test('the value comes from the place that was agreed to, and from no other', async () => {
  const { repoFile: file } = await personAndRepo({ repo: { env: { [name]: 'in the file' } } });
  const env = { [name]: 'in the environment' };
  const [inFile, inEnv] = [
    { kind: 'key', name, from: 'repo', file } as const,
    { kind: 'key', name, from: 'environment' } as const,
  ];
  expect(await agreedValue(inFile, env, box)).toBe('in the file');
  expect(await agreedValue(inEnv, env, box)).toBe('in the environment');
  await expect(agreedValue(inEnv, {}, box)).rejects.toThrow(SignInChangedError);
  const { localFile } = await personAndRepo();
  await expect(agreedValue({ ...inFile, file: localFile }, env, box)).rejects.toThrow(
    SignInChangedError,
  );
});
