import { guards } from './guards.ts';

// The two events of a top-level session's own calls to the operator (ADR 0063 § 3): `choices`,
// its `flux_choices`, quick-reply buttons for the question in the turn's reply, and `push`, its
// `flux_push`, an emergency ring. Each is logged on the session's own log inside the turn that
// made it, so a `choices` belongs to that turn and a later one in the same turn replaces it.
// The limits (`limits`) are the box's, checked where a call enters it (`typed`: the control
// socket and the tool). On the wire both are loose (`is`), as `report` is (report-payload.ts):
// a payload failing its guard is dropped as corrupt, so a later box that widens a limit must not
// make a cached device refuse its sync page (protocol.md § 8).

const { isString, isBoolean, isRecord, isArrayOf, isOptional } = guards;

// At most 6 buttons of at most 60 characters each: a phone shows them in a row or two. A push's
// text at most 500 characters, well inside what a push service carries once encrypted.
const limits = { options: 6, optionLength: 60, pushLength: 500 } as const;

export interface ChoicesPayload {
  options: string[];
}

// `notPushed` marks a push the box did not ring: its session already rang in the last 5 minutes,
// or the operator's `notifyOnAsk` is off (ADR 0061 § 1.4). `held` marks one logged inside quiet
// hours or a mute: it rings when they end. The box writes only `true` for each, never both.
export interface PushPayload {
  text: string;
  notPushed?: boolean;
  held?: boolean;
}

const isChoices = (v: unknown): v is ChoicesPayload =>
  isRecord(v) && isArrayOf(v['options'], isString);

const isPush = (v: unknown): v is PushPayload =>
  isRecord(v) &&
  isString(v['text']) &&
  isOptional(v['notPushed'], isBoolean) &&
  isOptional(v['held'], isBoolean);

const filled = (s: string): boolean => s.trim() !== '';

// The box's rules: one to 6 options, each saying something and at most 60 characters, none twice;
// a push's text saying something, in at most 500 characters.
const typedChoices = (v: unknown): v is ChoicesPayload =>
  isChoices(v) &&
  v.options.length > 0 &&
  v.options.length <= limits.options &&
  v.options.every((o) => filled(o) && o.length <= limits.optionLength) &&
  new Set(v.options).size === v.options.length;

const typedPush = (v: unknown): v is PushPayload =>
  isPush(v) && filled(v.text) && v.text.length <= limits.pushLength;

export const operatorPayloads: {
  limits: typeof limits;
  isChoices: typeof isChoices;
  isPush: typeof isPush;
  typedChoices: typeof typedChoices;
  typedPush: typeof typedPush;
} = { limits, isChoices, isPush, typedChoices, typedPush };
