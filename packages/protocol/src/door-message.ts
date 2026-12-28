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
  // its opening hello. Once it is approved it gets `members`.
  | { type: 'pair'; name: string; proof: string }
  // The box said no: a wrong or used-up secret, too late, or not approved.
  | { type: 'not_paired'; error: string };

type Of<T extends DoorMessage['type']> = Extract<DoorMessage, { type: T }>;

const { isShape, isOneOf, isList, isString, isOptional, isBoolean, isText } = guards;

const isMembers = isShape<Of<'members'>>({
  type: isOneOf(['members']),
  records: isList(isString),
  more: isOptional(isBoolean),
});
const isRemoved = isShape<Of<'removed'>>({ type: isOneOf(['removed']) });
const isRefused = isShape<Of<'refused'>>({ type: isOneOf(['refused']), see: ids.isMember });
const isPair = isShape<Of<'pair'>>({
  type: isOneOf(['pair']),
  name: isText(200),
  proof: ids.isKey,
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

export const doorMessage: { claims: typeof claims; is: typeof is } = { claims, is };
