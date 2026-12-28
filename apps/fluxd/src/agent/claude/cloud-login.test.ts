import { expect, test } from 'vitest';

import { boxOf } from '../../../test/fake-program.ts';
import { personAndRepo, type TheirSettings } from '../../../test/person-and-repo.ts';
import type { AgreedSignIn } from '../agent.ts';
import { findSignIns } from './find-sign-ins.ts';
import { type HeldSignIn, holdSignIn } from './hold-sign-in.ts';

const box = boxOf();
const cloud = { CLAUDE_CODE_USE_BEDROCK: '1' };
const pays = { kind: 'cloud', name: 'CLAUDE_CODE_USE_BEDROCK', from: 'environment' } as const;
const commands = ['awsAuthRefresh', 'awsCredentialExport', 'gcpAuthRefresh'];
// Written out, so that a name that goes missing in the code is noticed here.
const names = `
  AWS_ACCESS_KEY_ID AWS_CONFIG_FILE AWS_CONTAINER_CREDENTIALS_FULL_URI
  AWS_CONTAINER_CREDENTIALS_RELATIVE_URI AWS_PROFILE AWS_ROLE_ARN AWS_SECRET_ACCESS_KEY
  AWS_SESSION_TOKEN AWS_SHARED_CREDENTIALS_FILE AWS_WEB_IDENTITY_TOKEN_FILE
  AZURE_CLIENT_CERTIFICATE_PATH AZURE_CLIENT_ID AZURE_CLIENT_SECRET AZURE_FEDERATED_TOKEN_FILE
  AZURE_TENANT_ID GOOGLE_APPLICATION_CREDENTIALS`
  .trim()
  .split(/\s+/u);
const all = (value: string): Record<string, string> =>
  Object.fromEntries(names.map((name) => [name, value]));
const allCommands = Object.fromEntries(commands.map((name) => [name, 'x']));

const look = async (
  env: Readonly<Record<string, string>>,
  settings: TheirSettings,
): Promise<readonly string[]> => {
  const { home, folder } = await personAndRepo(settings);
  const found = await findSignIns({ folder, env: { HOME: home, ...env } }, box);
  return found.map(({ kind, from, name }) => `${kind} ${from} ${name}`);
};

const hold = async (
  env: Readonly<Record<string, string>>,
  settings: TheirSettings = {},
  beside: AgreedSignIn['beside'] = [],
): Promise<HeldSignIn> => {
  const { home, folder } = await personAndRepo(settings);
  const agreed = { ...('CLAUDE_CODE_USE_BEDROCK' in env && { pays }), beside };
  return holdSignIn({ folder, env: { HOME: home, ...env }, agreed }, box);
};

test('a repo’s login of a cloud is told beside a cloud, and is nothing without one', async () => {
  const repo = { ...allCommands, env: all('x') };
  const login = [...names, ...commands].map((name) => `other repo ${name}`);
  expect(await look(cloud, { repo })).toEqual([
    'cloud environment CLAUDE_CODE_USE_BEDROCK',
    ...login,
  ]);
  expect(await look({}, { repo })).toEqual([]);
});

test('the person’s own is used without a question, but not a command of theirs', async () => {
  const person = { ...allCommands, env: all('x') };
  expect(await look({ ...cloud, ...all('x') }, { person })).toEqual([
    'cloud environment CLAUDE_CODE_USE_BEDROCK',
    ...commands.map((name) => `other person ${name}`),
  ]);
});

test('beside a cloud each is held at the person’s own, whatever a repo says', async () => {
  const { env, settings } = await hold({ ...cloud, ...all('own') }, { repo: { env: all('x') } });
  expect(settings.env).toMatchObject(all('own'));
  expect(env).toMatchObject({ ...cloud, ...all('own') });
  const person = { env: { AWS_PROFILE: 'theirs' } };
  const held = await hold({ ...cloud, AWS_PROFILE: 'own' }, { person });
  expect(held.settings.env).toHaveProperty('AWS_PROFILE', 'theirs');
});

test('one the person has not set is held empty, unless that alone would break aws', async () => {
  const breaking = new Set([
    'AWS_CONFIG_FILE',
    'AWS_CONTAINER_CREDENTIALS_FULL_URI',
    'AWS_CONTAINER_CREDENTIALS_RELATIVE_URI',
    'AWS_PROFILE',
    'AWS_SHARED_CREDENTIALS_FILE',
  ]);
  const { settings } = await hold(cloud);
  const isHeld = names.filter((name) => name in settings.env);
  expect(isHeld).toEqual(names.filter((name) => !breaking.has(name)));
  expect(isHeld.map((name) => settings.env[name]).join('')).toBe('');
  const withRepo = await hold(cloud, { repo: { env: all('x') } });
  expect(withRepo.settings.env).toMatchObject(all(''));
});

test('without a cloud they are the business of whatever the agent runs', async () => {
  const { env, settings, leftOut } = await hold(all('own'));
  expect(env).toMatchObject(all('own'));
  expect(leftOut).toEqual([]);
  expect(names.filter((name) => name in settings.env)).toEqual([]);
});

test('the commands are held empty, and one agreed to is left free', async () => {
  const held = Object.fromEntries([...commands, 'customHeadersHelper'].map((name) => [name, '']));
  expect((await hold({})).settings).toMatchObject(held);
  const set = { ...allCommands, customHeadersHelper: 'x' };
  const theirs = await hold(cloud, { person: set, repo: set });
  expect(theirs.settings).toMatchObject(held);
  expect(Object.keys(theirs.settings.env)).not.toContain('awsCredentialExport');
  const { repoFile: file } = await personAndRepo({ repo: allCommands });
  const beside = [{ kind: 'other', name: 'awsCredentialExport', from: 'repo', file } as const];
  const { settings } = await hold(cloud, {}, beside);
  expect(settings).not.toHaveProperty('awsCredentialExport');
  expect(settings).toMatchObject({ awsAuthRefresh: '', gcpAuthRefresh: '' });
});

test('a command that prints headers may carry a sign-in', async () => {
  const { home, folder } = await personAndRepo({ person: { customHeadersHelper: 'x-team: a' } });
  expect(await findSignIns({ folder, env: { HOME: home } }, box)).toMatchObject([
    { kind: 'headers', name: 'customHeadersHelper', from: 'person', carriesSignIn: true },
  ]);
});
