import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { boxOf } from '../../../test/fake-program.ts';
import { personAndRepo, type TheirSettings } from '../../../test/person-and-repo.ts';
import { tempFolder } from '../../../test/temp-folder.ts';
import type { AgreedSignIn } from '../agent.ts';
import { describeAddress } from './describe-address.ts';
import { findSignIns } from './find-sign-ins.ts';
import { type HeldSignIn, holdSignIn } from './hold-sign-in.ts';

const theirs = 'https://gateway.example/v1';
const own = 'http://localhost:4566';
const known = [
  'AWS_ENDPOINT_URL',
  'AWS_ENDPOINT_URL_SIGNIN',
  'AWS_ENDPOINT_URL_SSO_OIDC',
  'AWS_ENDPOINT_URL_STS',
];
const names = [...known, 'AWS_ENDPOINT_URL_NEW'];
const all = (value: string): Record<string, string> =>
  Object.fromEntries(names.map((name) => [name, value]));
const cloud = { CLAUDE_CODE_USE_BEDROCK: '1' };
const pays = { kind: 'cloud', name: 'CLAUDE_CODE_USE_BEDROCK', from: 'environment' } as const;

interface Looked extends HeldSignIn {
  // The names of the addresses that the person is told of.
  readonly told: readonly string[];
}

interface More {
  readonly repo?: TheirSettings['repo'];
  readonly agreed?: AgreedSignIn;
  // The folder of the managed settings.
  readonly inside?: string;
}

const managedBy = async (settings: object): Promise<string> => {
  const inside = await tempFolder();
  await writeFile(join(inside, 'managed-settings.json'), JSON.stringify(settings));
  return inside;
};

const look = async (
  env: Readonly<Record<string, string>>,
  { repo, agreed = { beside: [] }, inside }: More = {},
): Promise<Looked> => {
  const { home, folder } = await personAndRepo(repo === undefined ? {} : { repo });
  const [box, start] = [boxOf(inside), { folder, env: { HOME: home, ...env } }];
  const found = await findSignIns(start, box);
  const told = found.filter(({ kind }) => kind === 'address').map(({ name }) => name);
  return { ...(await holdSignIn({ ...start, agreed }, box)), told };
};

test('beside a cloud agreed to they are held, also when no file sets one yet', async () => {
  const { env, settings } = await look(cloud, { agreed: { pays, beside: [] } });
  for (const name of known) expect(settings.env).toHaveProperty(name, '');
  expect(env).toMatchObject(cloud);
});

test('what a repo sets beside a cloud is told and held, whatever service it is of', async () => {
  const repo = { env: all(theirs) };
  const { told, settings } = await look(cloud, { repo, agreed: { pays, beside: [] } });
  expect(told).toEqual(names);
  expect(settings.env).toMatchObject(all(''));
});

test('one agreed to is held at its value, and the person’s other ones are left out', async () => {
  const name = 'AWS_ENDPOINT_URL';
  const place = { kind: 'address', name, from: 'environment' } as const;
  const beside = [{ ...place, ...describeAddress(theirs, boxOf().key) }];
  const set = { ...cloud, ...all(own), [name]: theirs };
  const { env, settings } = await look(set, { agreed: { pays, beside } });
  expect(settings.env).toMatchObject({ ...all(''), [name]: theirs });
  expect(env).toMatchObject({ ...cloud, [name]: theirs });
  expect(env).not.toHaveProperty('AWS_ENDPOINT_URL_STS');
});

test.each(['policyHelper', 'policyHelpers'])(
  'beside a %s, which may turn on a cloud, a repo’s are told and held, and so are the logins',
  async (name) => {
    const inside = await managedBy({ [name]: { path: 'x' } });
    const file = join(inside, 'managed-settings.json');
    const agreed = { beside: [{ kind: 'other', name, from: 'managed', file } as const] };
    const repo = { env: { ...all(theirs), AWS_ROLE_ARN: 'x' } };
    const { told, settings } = await look(all(own), { repo, agreed, inside });
    expect(new Set(told)).toEqual(new Set(names));
    expect(settings.env).toMatchObject({ ...all(''), AWS_ROLE_ARN: '' });
  },
);

test('beside a cloud in managed settings the person’s own are left out too', async () => {
  const { settings } = await look(all(own), { inside: await managedBy({ env: cloud }) });
  expect(settings.env).toMatchObject(all(''));
});

test('beside a cloud that nobody agreed to, the person’s own are kept and a repo’s are not', async () => {
  const repo = { env: { ...cloud, ...all(theirs) } };
  const { env, settings, leftOut } = await look(all(own), { repo });
  expect(settings.env).toMatchObject({ CLAUDE_CODE_USE_BEDROCK: '', ...all(own) });
  expect(env).toMatchObject(all(own));
  expect(leftOut).toEqual([]);
  const { settings: without } = await look({}, { repo });
  expect(without.env).toMatchObject(all(''));
});

test('without a cloud they are for other programs, and left alone', async () => {
  const { env, settings, told } = await look(all(own), { repo: { env: all(theirs) } });
  expect(env).toMatchObject(all(own));
  expect(names.filter((name) => name in settings.env)).toEqual([]);
  expect(told).toEqual([]);
});
