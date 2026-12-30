import type { Guard } from './guards.ts';
import { guards } from './guards.ts';

// How an app signs up for notifications at the box it is connected to, and off again (3-security,
// 3.8). Only for an app, and only for itself.

export interface PushSignUp {
  // The public key that the browser was given for this, as the box said it.
  key: string;
  // What the browser gave for it.
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushRequests {
  // The public half of the push key, for the browser. `endpoint`: where this app gets its
  // notifications now, or `null` if it gets none. That is so too after the key was made anew, as when
  // a member was removed: the app then signs up again.
  'push.key': {
    params: Record<string, unknown>;
    result: { key: string; endpoint: string | null };
  };
  // `null` signs off. `not_found`: that is not the key any more, so ask for it again.
  // `bad_request`: no push service can be at that address, or its keys are none.
  'push.target': {
    params: { target: PushSignUp | null };
    result: Record<string, unknown>;
  };
}

type Half<H extends 'params' | 'result'> = {
  [M in keyof PushRequests]: Guard<PushRequests[M][H]>;
};

const { isShape, isEither, isMatch, isText, isRecord } = guards;

const isNull = (value: unknown): value is null => value === null;
const isEndpoint = isMatch(/^https:\/\/.{1,2000}$/u);

const params: Half<'params'> = {
  'push.key': isRecord,
  'push.target': isShape<PushRequests['push.target']['params']>({
    target: isEither(
      isNull,
      isShape<PushSignUp>({
        key: isText(200),
        endpoint: isEndpoint,
        p256dh: isText(200),
        auth: isText(200),
      }),
    ),
  }),
};

const results: Half<'result'> = {
  'push.key': isShape<PushRequests['push.key']['result']>({
    key: isText(200),
    endpoint: isEither(isNull, isEndpoint),
  }),
  'push.target': isRecord,
};

export const pushAsks: { params: typeof params; results: typeof results } = { params, results };
