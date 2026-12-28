import type { PayingSignIn, RoutingSignIn, SettingPlace, SignInPlace } from '../agent.ts';
import type { Box } from './box.ts';
import { carriesSignIn } from './carries-sign-in.ts';
import { describeAddress } from './describe-address.ts';
import { record } from './record.ts';
import { settingsFiles } from './settings-files.ts';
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
  // Nothing can be held against managed settings, so a folder set there has to be seen.
  if (place.from === 'managed' && signInNames.folder.some((name) => name === place.name)) {
    return [{ kind: 'other', ...place }];
  }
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
// the person hears of it and can choose.
export const findSignIns = async (place: SignInPlace, box: Box): Promise<readonly Found[]> => {
  const files = await settingsFiles.all(place, box);
  const inFiles = await Promise.all(
    files.map(async (one) => {
      const { env: set, apiKeyHelper, proxyAuthHelper } = await settingsFiles.read(one, box);
      // A variable that has the name of a setting is not that setting.
      const variables = entries(record(set)).filter(([name]) => !name.endsWith('Helper'));
      return [...variables, ...entries({ apiKeyHelper, proxyAuthHelper })].flatMap(
        ([name, value]) => describe({ ...one, name }, value, box.key),
      );
    }),
  );
  const inEnvironment = entries(place.env)
    .filter(([name]) => !name.endsWith('Helper'))
    .flatMap(([name, value]) => describe({ name, from: 'environment' }, value, box.key));
  return [...inEnvironment, ...inFiles.flat()];
};
