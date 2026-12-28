import { chmod } from 'node:fs/promises';
import { expect, test } from 'vitest';

import { boxOf } from '../../../test/fake-program.ts';
import { personAndRepo } from '../../../test/person-and-repo.ts';
import { SettingsUnreadableError } from '../settings-unreadable-error.ts';
import { findSignIns } from './find-sign-ins.ts';

const box = boxOf();

test('each thing found is told by its name and place, and never by its value', async () => {
  const { home, folder, personFile, repoFile, localFile } = await personAndRepo({
    person: { apiKeyHelper: 'hidden', env: { ANTHROPIC_VERTEX_PROJECT_ID: 'hidden' } }, // secrets-allow: made up
    repo: { env: { HTTPS_PROXY: 'http://a:hidden@proxy.example', ANTHROPIC_MODEL: 'x' } }, // secrets-allow: made up
    local: { proxyAuthHelper: 'hidden', env: { CLAUDE_CODE_USE_BEDROCK: 1 } },
  });
  const env = { HOME: home, PATH: '/bin', ANTHROPIC_CUSTOM_HEADERS: 'x-api-key: hidden' }; // secrets-allow: made up
  const found = await findSignIns({ folder, env }, box);
  expect(found).toEqual([
    {
      kind: 'headers',
      name: 'ANTHROPIC_CUSTOM_HEADERS',
      from: 'environment',
      carriesSignIn: true,
    },
    { kind: 'other', name: 'ANTHROPIC_VERTEX_PROJECT_ID', from: 'person', file: personFile },
    { kind: 'key', name: 'apiKeyHelper', from: 'person', file: personFile },
    {
      kind: 'proxy',
      name: 'HTTPS_PROXY',
      from: 'repo',
      file: repoFile,
      origin: 'http://proxy.example',
      hasPath: false,
    },
    { kind: 'cloud', name: 'CLAUDE_CODE_USE_BEDROCK', from: 'repo', file: localFile },
    { kind: 'other', name: 'proxyAuthHelper', from: 'repo', file: localFile },
  ]);
});

test("the person's own proxy, and what goes with it, is not asked about", async () => {
  const env = { HTTPS_PROXY: 'http://own.example', NODE_EXTRA_CA_CERTS: '/own.pem' };
  const own = { proxyAuthHelper: 'own', env };
  const theirs = await personAndRepo({ person: own });
  const { folder, home } = theirs;
  expect(await findSignIns({ folder, env: { HOME: home, ...env } }, box)).toEqual([]);
  const { folder: repo } = await personAndRepo({ repo: own });
  const found = await findSignIns({ folder: repo, env: { HOME: home } }, box);
  expect(found.map(({ name }) => name)).toEqual([
    'HTTPS_PROXY',
    'NODE_EXTRA_CA_CERTS',
    'proxyAuthHelper',
  ]);
});

test('an empty value is none, and a variable is not the setting it is named after', async () => {
  const { home, folder } = await personAndRepo({
    repo: { apiKeyHelper: '', env: { apiKeyHelper: 'x', ANTHROPIC_API_KEY: '' } },
  });
  const env = { HOME: home, apiKeyHelper: 'x', ANTHROPIC_API_KEY: '' };
  expect(await findSignIns({ folder, env }, box)).toEqual([]);
});

test('settings in the home folder are found once, as the person’s', async () => {
  const { home } = await personAndRepo({ person: { env: { ANTHROPIC_API_KEY: 'x' } } });
  const found = await findSignIns({ folder: home, env: { HOME: home } }, box);
  expect(found).toMatchObject([{ from: 'person' }]);
});

test('settings that cannot be read, or not be understood, are an error', async () => {
  const broken = await personAndRepo({ repo: '{ "env": { // hidden' });
  const reading = findSignIns({ folder: broken.folder, env: { HOME: broken.home } }, box);
  await expect(reading).rejects.toThrow(SettingsUnreadableError);
  await expect(reading).rejects.not.toThrow('hidden');
  const closed = await personAndRepo({ person: {} });
  await chmod(closed.personFile, 0);
  const { folder, home } = closed;
  await expect(findSignIns({ folder, env: { HOME: home } }, box)).rejects.toThrow(
    SettingsUnreadableError,
  );
});
