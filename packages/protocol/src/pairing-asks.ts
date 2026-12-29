import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';
import type { MemberType } from './member-record.ts';

// How an app opens a pairing at the box it is connected to, and answers for the operator (3-security,
// 3.1). Only for an app, and on its own connection: if that ends, its pairing is cancelled.
export interface PairingRequests {
  // `link` is for the new member, and what it becomes is `type`. `until` is by the clock of the box.
  // Refused with `already_open`, also if it is the app's own, or `not_a_full_box`.
  'pairing.open': {
    params: { type: MemberType };
    result: { pairing: string; link: string; until: number };
  };
  // What the operator says of the digits. The answer says that it was heard, and the topic `pairing`
  // what came of it. `not_found`: not a pairing of this connection, or this is not asked any more.
  'pairing.answer': {
    params: { pairing: string; question: string; same: boolean };
    result: Record<string, unknown>;
  };
  // Fine too if it is over. After a yes it is too late, and `joined` comes.
  'pairing.cancel': { params: { pairing: string }; result: Record<string, unknown> };
}

export interface PairingQuestion {
  id: string;
  // The id that the new member will have.
  member: string;
  // The same six as on the new screen, or it is somebody else.
  digits: string;
  // What the new member calls itself. It may say anything: never show it close to the digits.
  name?: string | undefined;
  type: MemberType;
  // `says_app`, `says_box` or `says_nothing`: it does not say that it is what the link is for. To be
  // told first. One that an app does not know is told as a warning all the same.
  warning?: string | undefined;
}

// The topic `pairing`, to the connection that opened it and nobody else. At most one question, and
// then one end, which is the last.
export type PairingNews =
  | { pairing: string; state: 'asks'; question: PairingQuestion }
  | { pairing: string; state: 'joined'; member: string }
  // `wrong_tries`, `too_many_connections`, `too_late`, `newcomer_left`, `refused`, `cancelled`,
  // `removed`, `in_dispute`, `other_type` or `not_stored`. One that an app does not know has ended
  // all the same.
  | { pairing: string; state: 'ended'; why: string };

type Half<H extends 'params' | 'result'> = {
  [M in keyof PairingRequests]: Guard<PairingRequests[M][H]>;
};
type News<S extends PairingNews['state']> = Extract<PairingNews, { state: S }>;

const { isShape, isOneOf, isOptional, isEither, isText, isBoolean, isRecord } = guards;
const { isName, isTime } = fields;
const { isRandom, isMember } = ids;

const isType = isOneOf(['app', 'full', 'limited']);

const params: Half<'params'> = {
  'pairing.open': isShape<{ type: MemberType }>({ type: isType }),
  'pairing.answer': isShape<PairingRequests['pairing.answer']['params']>({
    pairing: isRandom,
    question: isRandom,
    same: isBoolean,
  }),
  'pairing.cancel': isShape<{ pairing: string }>({ pairing: isRandom }),
};

const results: Half<'result'> = {
  'pairing.open': isShape<PairingRequests['pairing.open']['result']>({
    pairing: isRandom,
    link: isText(4096),
    until: isTime,
  }),
  'pairing.answer': isRecord,
  'pairing.cancel': isRecord,
};

const isNews: Guard<PairingNews> = isEither(
  isShape<News<'asks'>>({
    pairing: isRandom,
    state: isOneOf(['asks']),
    question: isShape<PairingQuestion>({
      id: isRandom,
      member: isMember,
      digits: guards.isMatch(/^\d{6}$/u),
      name: isOptional(isText(200)),
      type: isType,
      warning: isOptional(isName),
    }),
  }),
  isEither(
    isShape<News<'joined'>>({ pairing: isRandom, state: isOneOf(['joined']), member: isMember }),
    isShape<News<'ended'>>({ pairing: isRandom, state: isOneOf(['ended']), why: isName }),
  ),
);

export const pairingAsks: {
  params: typeof params;
  results: typeof results;
  isNews: typeof isNews;
} = { params, results, isNews };
