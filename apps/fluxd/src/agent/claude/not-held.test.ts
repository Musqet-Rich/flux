import { expect, test } from 'vitest';

import { boxOf } from '../../../test/fake-program.ts';
import { personAndRepo, type TheirSettings } from '../../../test/person-and-repo.ts';
import type { AgreedSignIn, PayingSignIn, RoutingSignIn } from '../agent.ts';
import { findSignIns } from './find-sign-ins.ts';
import { holdSignIn } from './hold-sign-in.ts';

type One = PayingSignIn | RoutingSignIn;

const box = boxOf();
const mine = ({ from }: One): boolean => from === 'environment';
const inRepo = ({ from }: One): boolean => from === 'repo';
const isShared = ({ file = '' }: One): boolean => file.endsWith('settings.json');

const doesPay = (one: One): one is PayingSignIn => one.kind === 'key' || one.kind === 'cloud';
const agreedTo = (yes: readonly One[]): AgreedSignIn => {
  const pays = yes.find((one) => doesPay(one));
  return { ...(pays && { pays }), beside: yes.filter((one) => !doesPay(one)) };
};

// What of all that is found is not held, when the person agrees to some of it.
const notHeldWith = async (
  env: Readonly<Record<string, string>>,
  settings: TheirSettings,
  isAgreed: (one: One) => boolean,
): Promise<readonly string[]> => {
  const { home, folder } = await personAndRepo(settings);
  const place = { folder, env: { HOME: home, ...env } };
  const found = await findSignIns(place, box);
  const agreed = agreedTo(found.filter((one) => isAgreed(one)));
  return (await holdSignIn({ ...place, agreed }, box)).notHeld;
};

const set = (name: string, value: string): object => ({ env: { [name]: value } });

test.each([
  ['ANTHROPIC_API_KEY', 'x'],
  ['CLAUDE_CODE_USE_BEDROCK', '1'],
  ['ANTHROPIC_CUSTOM_HEADERS', 'x-team: a'],
  ['ANTHROPIC_VERTEX_PROJECT_ID', 'x'],
])('a yes to %s in the environment is none to the same name in a file', async (name, value) => {
  const env = { [name]: value };
  const both = { repo: set(name, value) };
  expect(await notHeldWith(env, both, mine)).toEqual([name]);
  expect(await notHeldWith(env, { person: set(name, value) }, mine)).toEqual([name]);
  expect(await notHeldWith(env, {}, mine)).toEqual([]);
});

test.each(['apiKeyHelper', 'customHeadersHelper', 'proxyAuthHelper'])(
  'a yes to %s in one file is none to it in another',
  async (name) => {
    const both = { repo: { [name]: 'one' }, local: { [name]: 'two' } };
    expect(await notHeldWith({}, both, isShared)).toEqual([name]);
    expect(await notHeldWith({}, { repo: { [name]: 'one' } }, isShared)).toEqual([]);
  },
);

test('headers can be agreed to in each of their places', async () => {
  const env = { ANTHROPIC_CUSTOM_HEADERS: 'x-team: a' };
  expect(await notHeldWith(env, { repo: { env } }, () => true)).toEqual([]);
});

test('the environment is left out, and an address is held, so neither stands in the way', async () => {
  const key = { ANTHROPIC_API_KEY: 'x' };
  expect(await notHeldWith(key, { repo: { env: key } }, inRepo)).toEqual([]);
  const own = { ANTHROPIC_BASE_URL: 'https://one.example' };
  const other = { env: { ANTHROPIC_BASE_URL: 'https://two.example' } };
  expect(await notHeldWith(own, { repo: other }, mine)).toEqual([]);
});
