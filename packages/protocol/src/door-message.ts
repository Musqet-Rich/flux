import { guards } from './guards.ts';
import { ids } from './ids.ts';

// What passes inside the encrypted channel below the frames: who is a member, and how a stranger
// becomes one. The rest of the app never sees these (2-messages-versions, 2.3, "the seam").

export type DoorMessage =
  // First on every connection, the whole list, in parts if `more` is true. Later, a new record.
  // Each record is the exact text that `memberRecord` reads.
  | { type: 'members'; records: string[]; more?: boolean | undefined }
  // To a removed member, which stops nothing by itself.
  | { type: 'removed' }
  // To a member in dispute: "refused, see (box)" (3-security, 2.4).
  | { type: 'refused'; see: string }
  // From a new member: its name, and the HMAC made with the secret of the link. Its keys are in
  // its opening hello. Once it is approved it gets `members`. `as` is what it is, so that whoever
  // approves is warned if the link was made for the other sort. `reveal` is what `commit` in its
  // opening hello is the SHA-256 of, and the box refuses the pairing if it is not. A name or `as` that is missing or
  // cannot be used is left out, and never keeps a member out (3-security, 2.4).
  | {
      type: 'pair';
      name?: string | undefined;
      proof: string;
      reveal: string;
      as?: 'app' | 'box' | undefined;
    }
  // The box said no: a wrong or used-up secret, too late, or not approved.
  | { type: 'not_paired'; error: string };

type Of<T extends DoorMessage['type']> = Extract<DoorMessage, { type: T }>;

const { isShape, isOneOf, isList, isString, isOptional, isBoolean, isText, isRecord } = guards;

const isMembers = isShape<Of<'members'>>({
  type: isOneOf(['members']),
  records: isList(isString),
  more: isOptional(isBoolean),
});
const isRemoved = isShape<Of<'removed'>>({ type: isOneOf(['removed']) });
const isRefused = isShape<Of<'refused'>>({ type: isOneOf(['refused']), see: ids.isMember });
const isSort = isOneOf(['app', 'box']);
const isName = isText(200);
const isPair = isShape<Of<'pair'>>({
  type: isOneOf(['pair']),
  name: isOptional(isName),
  proof: ids.isKey,
  reveal: ids.isKey,
  as: isOptional(isSort),
});
const isNotPaired = isShape<Of<'not_paired'>>({
  type: isOneOf(['not_paired']),
  error: isText(64),
});

const types: ReadonlySet<unknown> = new Set<DoorMessage['type']>([
  'members',
  'removed',
  'refused',
  'pair',
  'not_paired',
]);

// Whether a message is one of these by its type, well made or not.
const claims = (type: unknown): boolean => types.has(type);

const is = (value: unknown): value is DoorMessage =>
  isMembers(value) || isRemoved(value) || isRefused(value) || isPair(value) || isNotPaired(value);

// Nothing if it is none of these.
const read = (value: unknown): DoorMessage | undefined => {
  if (is(value)) return value;
  if (!isRecord(value)) return undefined;
  const { name, as, ...rest } = value;
  const pair = { ...rest, ...(isName(name) && { name }), ...(isSort(as) && { as }) };
  return isPair(pair) ? pair : undefined;
};

export const doorMessage: { claims: typeof claims; read: typeof read } = { claims, read };
