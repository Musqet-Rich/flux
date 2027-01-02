import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { SignInAnswer } from './sign-in.ts';
import { signIn } from './sign-in.ts';

// The value of each setting (4-session-life, 3.8; 5-accounts, 2; 2-messages-versions, 2.1 and 3.5).
// Which names they go by, their defaults and who gets them is in `settings`.

// In dollars per million tokens. A kind left out or `null` uses the shipped price.
export interface Price {
  input?: number | null | undefined;
  cacheRead?: number | null | undefined;
  cacheWrite5m?: number | null | undefined;
  cacheWrite1h?: number | null | undefined;
  output?: number | null | undefined;
}

export interface Notifications {
  'needs-you'?: boolean | null | undefined;
  idle?: boolean | null | undefined;
  done?: boolean | null | undefined;
  // Work on a box has stopped, as its account is used up, signed out or refused.
  'work-stops'?: boolean | null | undefined;
  // Quiet hours, as `HH:MM` in the time zone named.
  quiet?: { from: string; to: string; zone: string } | null | undefined;
  'muted-until'?: number | null | undefined;
}

// By names that a theme is free to choose. `null` is Flux's own colour: a writer that changes to a
// theme without a name writes it so, or `carryOver` keeps the colour of the old theme.
type Palette = Record<string, string | null>;

export interface Colours {
  light: Palette;
  dark: Palette;
}

export interface Theme {
  mode?: 'system' | 'light' | 'dark' | null | undefined;
  // `null` is Flux's own.
  colours?: Colours | null | undefined;
}

export interface SettingValues {
  send: 'steer' | 'queue';
  away: 'ask-after-24h' | 'carry-on' | 'ask';
  // Days.
  'settle-after': number | 'off';
  'compact-at': number;
  'team-limit': number;
  'remove-merged-worktrees': boolean;
  'keep-details': number | 'forever';
  notifications: Notifications;
  theme: Theme;
  instructions: string;
  // The Director's session.
  director: string;
  relays: string[];
  model: string;
  effort: string;
  price: Price;
  required: boolean;
  // What a person calls the box. It wins over the name in its `box.info`.
  name: string;
  current: string;
  next: string;
  'go-back': boolean;
  'go-back-from-api': boolean;
  'sign-in': SignInAnswer;
}

const {
  isShape,
  isOneOf,
  isMaybe,
  isEither,
  isList,
  isText,
  isMatch,
  isBoolean,
  isNumber,
  isWhole,
} = guards;

const isPrice = isMaybe((value): value is number => isNumber(value) && value >= 0);
const isClock = isMatch(/^(?:[01]\d|2[0-3]):[0-5]\d$/u);
const isDays = isWhole(1);
const isName = isText(300);

const isPalette: Guard<Palette> = (value): value is Palette =>
  guards.isRecord(value) &&
  Object.values(value).every((colour) => colour === null || isText(100)(colour));

export const settingValues: { [K in keyof SettingValues]: Guard<SettingValues[K]> } = {
  send: isOneOf(['steer', 'queue']),
  away: isOneOf(['ask-after-24h', 'carry-on', 'ask']),
  'settle-after': isEither(isDays, isOneOf(['off'])),
  'compact-at': isWhole(67_000),
  'team-limit': isWhole(1),
  'remove-merged-worktrees': isBoolean,
  'keep-details': isEither(isDays, isOneOf(['forever'])),
  notifications: isShape<Notifications>({
    'needs-you': isMaybe(isBoolean),
    idle: isMaybe(isBoolean),
    done: isMaybe(isBoolean),
    'work-stops': isMaybe(isBoolean),
    quiet: isMaybe(
      isShape<{ from: string; to: string; zone: string }>({
        from: isClock,
        to: isClock,
        zone: isText(100),
      }),
    ),
    'muted-until': isMaybe(isWhole(0, 8.64e15)),
  }),
  theme: isShape<Theme>({
    mode: isMaybe(isOneOf(['system', 'light', 'dark'])),
    colours: isMaybe(isShape<Colours>({ light: isPalette, dark: isPalette })),
  }),
  instructions: isText(64 * 1024),
  director: ids.isSession,
  relays: isList(isText(2048)),
  model: isName,
  effort: isName,
  price: isShape<Price>({
    input: isPrice,
    cacheRead: isPrice,
    cacheWrite5m: isPrice,
    cacheWrite1h: isPrice,
    output: isPrice,
  }),
  required: isBoolean,
  name: isName,
  current: isName,
  next: isName,
  'go-back': isBoolean,
  'go-back-from-api': isBoolean,
  'sign-in': signIn.isAnswer,
};
