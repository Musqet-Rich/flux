import { features } from './features.ts';
import { fields } from './fields.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';

// The four frames that carry everything between an app and a box and between two boxes
// (2-messages-versions, 2.3). What is in `params`, `result` and `data` is checked by method and
// by topic: `requests` and `topics`.

export interface FrameError {
  code: string;
  text: string;
  // With `newer`: the exact text of the entry in force, for the app to show instead.
  entry?: string | undefined;
}

export type Frame =
  // First, both ways. `clock` is the sender's, to correct times by.
  | {
      type: 'hello';
      version: string;
      features: string[];
      clock: number;
      // Only before 3.0.0: the shared `rcFormat`. If it differs, the two refuse each other (3.5).
      rcFormat?: number | undefined;
    }
  // `to` is a box or a session, if it is not for the box connected to. It is passed on once.
  | { type: 'req'; id: string; method: string; params: unknown; to?: string | undefined }
  // In parts if `more` is true, each with the id of the request.
  | { type: 'res'; id: string; ok: true; result: unknown; more?: boolean | undefined }
  | { type: 'res'; id: string; ok: false; error: FrameError }
  // No answer expected.
  | { type: 'live'; topic: string; data: unknown };

// The codes a 3.0 box answers with. `unsupported` is for a method it does not know, `behind` for a
// box that holds less than the app has seen, `newer` for a value that has changed since, and `away`
// for a request with `to` whose box is asleep or cannot be reached: ask again when it is awake. It
// is `away` too if that box goes away after the request was passed on, so it may have been done. An
// app whose own time for an answer runs out takes that the same way. A `to` that will never come,
// as it is no member, or a session that nobody knows or that is on a box that is no member, is
// `not_found`. `disk_full`: nothing was stored. `already_open` and `not_a_full_box` are only for `pairing.open`,
// `no_folder` for `diff.*`, `files.*` and `terminal.*`, `no_repo` and `too_slow` for the first two of
// them, `busy` for `terminal.run` and `signin.*`, and `overtaken` for `search`. Those after it are only for
// `signin.*` (`SignInRequests`). `too_much`: of `attachment.put` more
// waits of this app than the box keeps, and for `files.read` the file is larger than it sends.
export type ErrorCode =
  | 'unsupported'
  | 'behind'
  | 'newer'
  | 'bad_request'
  | 'not_found'
  | 'away'
  | 'failed'
  | 'disk_full'
  | 'already_open'
  | 'not_a_full_box'
  | 'too_much'
  | 'no_folder'
  | 'no_repo'
  | 'too_slow'
  | 'busy'
  | 'overtaken'
  | 'not_allowed'
  | 'no_agent'
  | 'bad_link'
  | 'bad_code'
  | 'refused'
  | 'timed_out'
  | 'not_saved';

type Of<T extends Frame['type']> = Extract<Frame, { type: T }>;

const { isShape, isOneOf, isOptional, isEither, isText, isString, isBoolean, isWhole } = guards;

const isAnything = (value: unknown): value is unknown => value !== undefined;
const isName = isText(64);

const isHello = isShape<Of<'hello'>>({
  type: isOneOf(['hello']),
  version: isName,
  features: features.isFeatures,
  clock: fields.isTime,
  rcFormat: isOptional(isWhole(0)),
});
const isRequest = isShape<Of<'req'>>({
  type: isOneOf(['req']),
  id: ids.isRandom,
  method: isName,
  params: isAnything,
  to: isOptional(isEither(ids.isMember, ids.isSession)),
});
const isResult = isShape<Extract<Frame, { ok: true }>>({
  type: isOneOf(['res']),
  id: ids.isRandom,
  ok: isOneOf([true]),
  result: isAnything,
  more: isOptional(isBoolean),
});
const isError = isShape<Extract<Frame, { ok: false }>>({
  type: isOneOf(['res']),
  id: ids.isRandom,
  ok: isOneOf([false]),
  error: isShape<FrameError>({ code: isName, text: isString, entry: isOptional(isString) }),
});
const isLive = isShape<Of<'live'>>({
  type: isOneOf(['live']),
  topic: isName,
  data: isAnything,
});

const types: ReadonlySet<unknown> = new Set<Frame['type']>(['hello', 'req', 'res', 'live']);

// Whether a message is a frame by its type, well made or not.
const claims = (type: unknown): boolean => types.has(type);

const is = (value: unknown): value is Frame =>
  isHello(value) || isRequest(value) || isResult(value) || isError(value) || isLive(value);

export const frame: { claims: typeof claims; is: typeof is } = { claims, is };
