// The building blocks of every type guard here (ADR 0009). What arrives is `unknown` until a guard
// says otherwise. A guard never changes or copies what it looks at, so fields it does not know
// stay where they were.

export type Guard<T> = (value: unknown) => value is T;

type Shape<T> = { [K in keyof T]-?: Guard<T[K]> };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';

const isString = (value: unknown): value is string => typeof value === 'string';

// A number JSON can carry.
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

// A whole number that a double holds exactly.
const isWhole =
  (min: number, max: number = Number.MAX_SAFE_INTEGER): Guard<number> =>
  (value): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;

// Text with something in it and at most `max` UTF-16 units.
const isText =
  (max: number): Guard<string> =>
  (value): value is string =>
    typeof value === 'string' && value !== '' && value.length <= max;

const isMatch =
  (pattern: RegExp): Guard<string> =>
  (value): value is string =>
    typeof value === 'string' && pattern.test(value);

const isOneOf =
  <const T extends readonly (string | boolean)[]>(options: T): Guard<T[number]> =>
  (value): value is T[number] =>
    options.some((option) => option === value);

const isEither =
  <A, B>(a: Guard<A>, b: Guard<B>): Guard<A | B> =>
  (value): value is A | B =>
    a(value) || b(value);

const isList =
  <T>(item: Guard<T>, max: number = Infinity): Guard<T[]> =>
  (value): value is T[] =>
    Array.isArray(value) && value.length <= max && value.every((one) => item(one));

// For messages: the field may be missing, and `null` is wrong.
const isOptional =
  <T>(guard: Guard<T>): Guard<T | undefined> =>
  (value): value is T | undefined =>
    value === undefined || guard(value);

// For values: missing says "I do not know this field", `null` says "there is none"
// (2-messages-versions, 2.1 item 11). A reader treats both as none.
const isMaybe =
  <T>(guard: Guard<T>): Guard<T | null | undefined> =>
  (value): value is T | null | undefined =>
    value === undefined || value === null || guard(value);

// The type checker holds `fields` to every field of `T`, so none can be forgotten.
const isShape = <T extends object>(fields: Shape<T>): Guard<T> => {
  const checks = Object.entries<Guard<unknown>>(fields);
  return (value): value is T =>
    isRecord(value) && checks.every(([name, guard]) => guard(value[name]));
};

export const guards: {
  isRecord: typeof isRecord;
  isBoolean: typeof isBoolean;
  isString: typeof isString;
  isNumber: typeof isNumber;
  isWhole: typeof isWhole;
  isText: typeof isText;
  isMatch: typeof isMatch;
  isOneOf: typeof isOneOf;
  isEither: typeof isEither;
  isList: typeof isList;
  isOptional: typeof isOptional;
  isMaybe: typeof isMaybe;
  isShape: typeof isShape;
} = {
  isRecord,
  isBoolean,
  isString,
  isNumber,
  isWhole,
  isText,
  isMatch,
  isOneOf,
  isEither,
  isList,
  isOptional,
  isMaybe,
  isShape,
};
