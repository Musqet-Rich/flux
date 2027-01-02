import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { SettingValues } from './setting-values.ts';
import { settingValues } from './setting-values.ts';

// Every setting of 3.0. A setting is an entry of kind `setting` with a `name` and a `value`; where
// the design writes `setting/send`, the name is `send`.

export type SettingSort = keyof SettingValues;

// What a name stands for: `box/<box>/go-back` is the sort `go-back` of that box,
// `box/<box>/sign-in/<id>` its sort `sign-in` for what was found under that id, and
// `price/<agent>/<model>` the sort `price` of that agent and model.
export interface SettingName {
  sort: SettingSort;
  box?: string;
  // The feature, agent, agent and model, or id behind the sort.
  of?: string;
}

// A box is full or limited, and one default differs by it.
type BoxType = 'full' | 'limited';

// `null` means there is none: an agent's own model, Flux's own relay, no Director yet, a box goes
// by the name of its computer, and nobody has answered, so ask.
type Defaults = { [K in SettingSort]: SettingValues[K] | null };

const defaults: Defaults = {
  send: 'steer',
  away: 'ask-after-24h',
  'settle-after': 3,
  'compact-at': 200_000,
  'team-limit': 8,
  'remove-merged-worktrees': true,
  'keep-details': 90,
  notifications: {
    'needs-you': true,
    idle: false,
    done: false,
    'work-stops': true,
    quiet: null,
    'muted-until': null,
  },
  theme: { mode: 'system', colours: null },
  instructions: null,
  director: null,
  relays: null,
  model: null,
  effort: null,
  price: null,
  required: false,
  name: null,
  current: null,
  next: null,
  'go-back': false,
  'go-back-from-api': true,
  'sign-in': null,
};

const limitedDefaults: Defaults = { ...defaults, 'go-back': true };

const plain = [
  'send',
  'away',
  'settle-after',
  'compact-at',
  'team-limit',
  'remove-merged-worktrees',
  'keep-details',
  'notifications',
  'theme',
  'instructions',
  'director',
  'relays',
] as const;
const perBox = ['name', 'current', 'next', 'go-back', 'go-back-from-api'] as const;
const perAgent = ['model', 'effort'] as const;

// These stay among full boxes and apps. Everything else goes to limited members as well, a box's
// own settings only to that box (3-security, 3.5).
const notForLimited: ReadonlySet<SettingSort> = new Set<SettingSort>([
  'send',
  'team-limit',
  'notifications',
  'theme',
  'director',
]);

// No session may write these, the Director's neither (3-security, 3.6). An entry does not say who
// asked for it, so the box that accepts the change has to look. It also has to check that the
// Director does not choose an API account as `current` or `next`: that depends on the account's
// type, which is not known here.
const forApps: ReadonlySet<SettingSort> = new Set<SettingSort>(['director', 'name', 'sign-in']);

const pick = <T extends string>(options: readonly T[], text: string): T | undefined =>
  options.find((option) => option === text);

const readBoxName = (rest: string): SettingName | undefined => {
  const box = rest.slice(0, 22);
  if (!ids.isMember(box) || rest.charAt(22) !== '/') return undefined;
  const name = rest.slice(23);
  const found = 'sign-in/';
  if (name.startsWith(found)) {
    const of = name.slice(found.length);
    return ids.isRandom(of) ? { sort: 'sign-in', box, of } : undefined;
  }
  const sort = pick(perBox, name);
  return sort === undefined ? undefined : { sort, box };
};

// Nothing if 3.0 has no such setting. The entry is kept and passed on all the same.
const readName = (name: string): SettingName | undefined => {
  const slash = name.indexOf('/');
  if (slash === -1) {
    const sort = pick(plain, name);
    return sort === undefined ? undefined : { sort };
  }
  const first = name.slice(0, slash);
  const of = name.slice(slash + 1);
  if (first === 'box') return readBoxName(of);
  // Any name behind `required/` counts, or an odd one could be missed (`features`).
  if (first === 'required') return { sort: first, of };
  if (first === 'price') return /^[^/]+\/./u.test(of) ? { sort: first, of } : undefined;
  const sort = pick(perAgent, first);
  return sort === undefined || of === '' || of.includes('/') ? undefined : { sort, of };
};

const writeName = ({ sort, box, of }: SettingName): string => {
  const last = of === undefined ? sort : `${sort}/${of}`;
  return box === undefined ? last : `box/${box}/${last}`;
};

// Whether a box of 3.0 can go by this entry. If not, it goes by the newest one it does understand.
const understands = (name: string, value: unknown): boolean => {
  const found = readName(name);
  return found !== undefined && (value === null || settingValues[found.sort](value));
};

// What a setting is, given the value in force or nothing if there is none. A field of it that is
// missing or `null` is at its own default.
const resolve = <K extends SettingSort>(
  sort: K,
  value: unknown,
  type: BoxType,
): SettingValues[K] | null => {
  const base = (type === 'limited' ? limitedDefaults : defaults)[sort];
  const whole: unknown =
    guards.isRecord(value) && guards.isRecord(base)
      ? Object.fromEntries([
          ...Object.entries(base),
          ...Object.entries(value).filter(([, field]) => field !== null),
        ])
      : value;
  return settingValues[sort](whole) ? whole : base;
};

// Whether a full box gives this setting to that limited member.
const goesTo = (name: string, limitedBox: string): boolean => {
  const found = readName(name);
  if (found === undefined || notForLimited.has(found.sort)) return false;
  return found.box === undefined || found.box === limitedBox;
};

const onlyApp = (name: string): boolean => {
  const found = readName(name);
  return found !== undefined && forApps.has(found.sort);
};

export const settings: {
  readName: typeof readName;
  writeName: typeof writeName;
  understands: typeof understands;
  resolve: typeof resolve;
  goesTo: typeof goesTo;
  onlyApp: typeof onlyApp;
} = { readName, writeName, understands, resolve, goesTo, onlyApp };
