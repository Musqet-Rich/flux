import type { MemberType, PairingNews } from '@flux/protocol';
import { pairingLink } from '@flux/protocol';

import type { MemberLine } from '../connection/member-line.ts';
import type { PairingDesk } from '../pairing/pairing-desk.ts';
import { PairingRefusedError } from '../pairing/pairing-refused-error.ts';
import type { Pairing } from '../pairing/pairing.ts';
import type { Methods } from './reading.ts';
import { refusal } from './refusal.ts';

export interface AppPairingOptions {
  open: PairingDesk['open'];
  // The public key of this box, and where it can be reached, the first one first: for the link.
  key: string;
  relays: () => readonly string[];
  send: MemberLine['send'];
  warn: (sentence: string) => void;
}

export interface AppPairing {
  methods: Methods;
  // The line of the app has ended, and with it its screen.
  gone: () => void;
}

interface Opened {
  id: string;
  link: string;
  pairing: Pairing;
  // The question that waits for the operator.
  asked?: string;
}

const notYours = refusal('not_found', 'there is no such pairing on this connection');

const start = (
  { open, key, relays }: AppPairingOptions,
  type: MemberType,
  tell: (news: PairingNews) => void,
): Opened => {
  const id = crypto.randomUUID();
  // First, as nothing would close the pairing again if this went wrong.
  const [relay = ''] = relays();
  const pairing = open(type, {
    ask: (question) => {
      opened.asked = question.id;
      tell({ pairing: id, state: 'asks', question });
    },
    over: (outcome) => {
      delete opened.asked;
      tell(
        outcome.type === 'joined'
          ? { pairing: id, state: 'joined', member: outcome.id }
          : { pairing: id, state: 'ended', why: outcome.why },
      );
    },
  });
  const link = pairingLink.write({ relay, key, secret: pairing.secret });
  const opened: Opened = { id, link, pairing };
  return opened;
};

// What one connected app can do about new members (3-security, 3.1). It knows only of the pairing
// that it opened itself, and no other app hears of that. Neither the link nor the digits go anywhere
// but to that app.
export const appPairing = (options: AppPairingOptions): AppPairing => {
  const { send, warn } = options;
  let last: Opened | undefined;
  let isGone = false;
  const tell = (data: PairingNews): void => {
    if (!isGone) send({ type: 'live', topic: 'pairing', data });
  };
  const approve = async (pairing: Pairing, question: string): Promise<void> => {
    try {
      await pairing.approve(question);
    } catch {
      warn('a new member could not be let in, as something went wrong. Try it again.');
    }
  };
  const methods: Methods = {
    'pairing.open': ({ type }) => {
      // Nobody could end it again, and it would keep all others from pairing.
      if (isGone) return refusal('failed', 'this connection has ended');
      try {
        last = start(options, type, tell);
      } catch (error) {
        if (!(error instanceof PairingRefusedError)) throw error;
        return refusal(error.why === 'closed' ? 'failed' : error.why, error.message);
      }
      return { parts: [{ pairing: last.id, link: last.link, until: last.pairing.until }] };
    },
    'pairing.answer': ({ pairing: id, question, same }) => {
      if (last?.id !== id) return notYours;
      const { pairing, asked } = last;
      if (asked !== question) return refusal('not_found', 'this is not asked any more');
      // It is answered once.
      delete last.asked;
      if (same) void approve(pairing, question);
      else pairing.refuse(question);
      return { parts: [{}] };
    },
    'pairing.cancel': ({ pairing: id }) => {
      if (last?.id !== id) return notYours;
      last.pairing.cancel();
      return { parts: [{}] };
    },
  };
  return {
    methods,
    gone: () => {
      isGone = true;
      last?.pairing.cancel();
    },
  };
};
