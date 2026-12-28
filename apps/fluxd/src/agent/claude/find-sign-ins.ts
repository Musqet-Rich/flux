import { join } from 'node:path';

import type { PayingSignIn, RoutingSignIn, SettingPlace, SignInPlace } from '../agent.ts';
import { carriesSignIn } from './carries-sign-in.ts';
import { claudeFolder } from './claude-folder.ts';
import { describeAddress } from './describe-address.ts';
import { readSettings } from './read-settings.ts';
import { record } from './record.ts';
import { settingsText } from './settings-text.ts';
import { signInKind } from './sign-in-kind.ts';
import { signInNames } from './sign-in-names.ts';

type Found = PayingSignIn | RoutingSignIn;

const describe = (place: SettingPlace, value: string, boxKey: Uint8Array): readonly Found[] => {
  const kind = signInKind(place.name);
  // The person's own proxy, and whom they trust behind it, are used without a question.
  const own = place.from === 'environment' || place.from === 'person';
  const askedOnlyOfOthers =
    kind === 'proxy' ||
    place.name === 'proxyAuthHelper' ||
    signInNames.trust.some((name) => name === place.name);
  if (kind === undefined || (own && askedOnlyOfOthers)) return [];
  if (kind === 'headers') return [{ kind, ...place, carriesSignIn: carriesSignIn(value) }];
  if (kind === 'address' || kind === 'proxy') {
    return [{ kind, ...place, ...describeAddress(value, boxKey) }];
  }
  return [{ kind, ...place }];
};

const entries = (
  values: Readonly<Record<string, unknown>>,
): readonly (readonly [string, string])[] =>
  Object.entries(values).flatMap(([name, value]) => {
    const text = settingsText(value);
    return text === undefined ? [] : [[name, text] as const];
  });

// All that is set for a session and decides who pays or where its messages go, by name and
// place. Whatever `holdSignIn` leaves out because nobody agreed to it is in this list, so that
// the person hears of it and can choose. Managed settings are not looked at yet.
export const findSignIns = async (
  { folder, env, ...account }: SignInPlace,
  boxKey: Uint8Array,
): Promise<readonly Found[]> => {
  const person = join(claudeFolder({ env, ...account }), 'settings.json');
  const files = [
    { from: 'person', file: person } as const,
    ...['settings.json', 'settings.local.json']
      .map((name) => ({ from: 'repo', file: join(folder, '.claude', name) }) as const)
      // The home folder's own settings are the person's.
      .filter(({ file }) => file !== person),
  ];
  const inFiles = await Promise.all(
    files.map(async (place) => {
      const { env: set, apiKeyHelper, proxyAuthHelper } = await readSettings(place.file);
      // A variable that has the name of a setting is not that setting.
      const variables = entries(record(set)).filter(([name]) => !name.endsWith('Helper'));
      return [...variables, ...entries({ apiKeyHelper, proxyAuthHelper })].flatMap(
        ([name, value]) => describe({ ...place, name }, value, boxKey),
      );
    }),
  );
  const inEnvironment = entries(env)
    .filter(([name]) => !name.endsWith('Helper'))
    .flatMap(([name, value]) => describe({ name, from: 'environment' }, value, boxKey));
  return [...inEnvironment, ...inFiles.flat()];
};
