import type { PayingSignIn, RoutingSignIn, SettingPlace, SignInPlace } from '../agent.ts';
import type { Box } from './box.ts';
import { carriesSignIn } from './carries-sign-in.ts';
import { cloudKinds } from './cloud-kinds.ts';
import { describeAddress } from './describe-address.ts';
import { settingsFiles } from './settings-files.ts';
import { signInEntries } from './sign-in-entries.ts';
import { signInKind } from './sign-in-kind.ts';
import { signInNames } from './sign-in-names.ts';
import { signInSettings } from './sign-in-settings.ts';

type Found = PayingSignIn | RoutingSignIn;

const { folder, trust, cloudLogin } = signInNames;
const folders = new Set<string>(folder);
// The person's own proxy, whom they trust behind it, and their own login of a cloud they agreed
// to are used without a question.
const askedOnlyOfOthers = new Set<string>([...trust, ...cloudLogin, 'proxyAuthHelper']);
const cloudOnly = new Set<string>([...cloudLogin, ...signInSettings.cloud]);
const isOnlyBesideCloud = (name: string): boolean =>
  cloudOnly.has(name) || cloudKinds.isAddress(name);

const describe = (
  where: Omit<SettingPlace, 'name'>,
  [name, value]: readonly [string, string],
  boxKey: Uint8Array,
): readonly Found[] => {
  const place = { name, ...where };
  const kind = signInKind(place.name);
  const own = place.from === 'environment' || place.from === 'person';
  // Nothing can be held against managed settings, so a folder set there has to be seen.
  if (place.from === 'managed' && folders.has(place.name)) return [{ kind: 'other', ...place }];
  if (kind === undefined) return [];
  if (own && (kind === 'proxy' || askedOnlyOfOthers.has(place.name))) return [];
  if (kind === 'headers') {
    // What a command will print is not known, and so in doubt.
    const isCommand = place.name === 'customHeadersHelper';
    return [{ kind, ...place, carriesSignIn: isCommand || carriesSignIn(value) }];
  }
  if (kind === 'address' || kind === 'proxy') {
    return [{ kind, ...place, ...describeAddress(value, boxKey) }];
  }
  return [{ kind, ...place }];
};

// All that is set for a session and decides who pays or where its messages go, by name and
// place. Whatever `holdSignIn` leaves out because nobody agreed to it is in this list, so that
// the person hears of it and can choose.
export const findSignIns = async (place: SignInPlace, box: Box): Promise<readonly Found[]> => {
  const files = await settingsFiles.all(place, box);
  const inFiles = await Promise.all(
    files.map(async (one) => {
      const forms = await settingsFiles.read(one, box);
      return forms
        .flatMap((settings) => signInEntries(settings, one.from))
        .flatMap((entry) => describe(one, entry, box.key));
    }),
  );
  const inEnvironment = signInEntries({ env: place.env }, 'environment').flatMap((entry) =>
    describe({ from: 'environment' }, entry, box.key),
  );
  // The same thing in two forms of one file is one thing.
  const byText = new Map(
    [...inEnvironment, ...inFiles.flat()].map((one) => [JSON.stringify(one), one] as const),
  );
  const all = [...byText.values()];
  return all.some((one) => cloudKinds.mayTurnOn(one))
    ? all
    : all.filter(({ name }) => !isOnlyBesideCloud(name));
};
