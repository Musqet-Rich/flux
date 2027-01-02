import type { MemberType } from '@flux/protocol';
import { pairingLink } from '@flux/protocol';

import type { Arrival } from '../connection/arrival.ts';
import type { PairingDesk } from '../pairing/pairing-desk.ts';
import { PairingRefusedError } from '../pairing/pairing-refused-error.ts';
import type { Pairing } from '../pairing/pairing.ts';
import type { Outcome, Question, WhyEnded } from '../pairing/pairing-screen.ts';
import { askYesNo } from './ask-yes-no.ts';
import { CommandFailedError } from './command-failed-error.ts';
import { quotedName } from './quoted-name.ts';
import type { Terminal } from './terminal.ts';

export interface PairOptions {
  desk: Pick<PairingDesk, 'open'>;
  // The public key of this box.
  key: string;
  // Where it can be reached, the first one first.
  relays: () => readonly string[];
  // Whether it is at the first one.
  arrival: Pick<Arrival, 'isThere' | 'within'>;
  fault: (error: unknown) => void;
}

const whyEnded: Record<WhyEnded, string> = {
  wrong_tries: 'three wrong tries. Somebody who does not have the link may be trying',
  too_many_connections: 'too many connections. Somebody may be trying to get in',
  too_late: 'the ten minutes are over',
  newcomer_left: 'the new member went away',
  refused: 'you said no. If the digits were not the same, somebody else may have the link',
  cancelled: 'it was cancelled',
  removed: 'it was removed before. It needs a new key',
  in_dispute: 'somebody says that it was removed. `fluxd members` shows who',
  other_type: 'it is a member already, of another type',
  not_stored: 'the member list could not be stored. There may be no room on the disk',
};

const becomes: Record<MemberType, string> = {
  app: 'It becomes an app: it sees everything and can do everything.',
  full: 'It becomes a full box: it holds everything, and lets others in.',
  limited:
    'It becomes a limited box: it gets only what it works on.\n' +
    'This box cannot serve a limited box yet. It becomes a member, and its connection closes.',
};

const warnings: Record<NonNullable<Question['warning']>, string> = {
  says_app: 'CAREFUL: it says that it is an app, and this link is for a box.',
  says_box: 'CAREFUL: it says that it is a box, and this link is for an app.',
  says_nothing: 'CAREFUL: it does not say what it is.',
};

const invite = (type: MemberType, link: string): string =>
  type === 'app'
    ? `Open this link on the new device:\n\n  ${link}\n`
    : `Run this on the new machine. Send it there by a way that nobody else can write to:\n\n  fluxd join ${link}\n`;

// The name stands far from the digits, as it may say anything, also six digits.
const question = ({ digits, name, type, warning }: Question): string =>
  [
    ...(warning === undefined ? [] : [warnings[warning]]),
    name === undefined
      ? 'Somebody wants in, without a name.'
      : `Somebody wants in: ${quotedName(name)}`,
    becomes[type],
    '',
    'The new screen shows six digits. They must be these:',
    '',
    `  ${digits}`,
    '',
  ].join('\n');

// Another relay is gone to after some seconds, and one that was away is tried again every half a minute
// at most. Then it has to let the box in. Too short for one case: a try that hangs takes 20 seconds, and the
// wait after it up to 30. Who meets that reads that the box is not there yet, and types it again.
const patience = 40;

// The relay that the link names, once this box is there. A link that is opened sooner finds no box, and
// that uses it up.
const relayReached = async (
  terminal: Terminal,
  { relays, arrival }: Pick<PairOptions, 'relays' | 'arrival'>,
): Promise<string> => {
  if (!arrival.isThere()) {
    terminal.say(
      `Waiting until this box is at the relay ${relays()[0]}, for ${patience} seconds at most.`,
    );
  }
  const isThere = await arrival.within(patience, terminal.gone);
  const [relay = ''] = relays();
  if (isThere) return relay;
  throw new CommandFailedError(
    `this box is not at the relay ${relay}, so nobody could be let in and there is no link. ` +
      '`fluxd relay` shows which relay it uses. See whether that one runs, and type `fluxd pair` again.',
  );
};

// `fluxd pair`: one pairing, for as long as the terminal is there (3-security, 3.1). Neither the
// link nor the digits are written anywhere else.
export const pairCommand = async (
  terminal: Terminal,
  type: MemberType,
  { desk, key, fault, ...where }: PairOptions,
): Promise<void> => {
  const over = Promise.withResolvers<Outcome>();
  const decide = async (asked: Question): Promise<void> => {
    terminal.say(question(asked));
    if (await askYesNo(terminal, 'Are they the same?')) await pairing.approve(asked.id);
    else pairing.refuse(asked.id);
  };
  const open = (): Pairing => {
    try {
      return desk.open(type, {
        ask: (asked) => {
          decide(asked).catch(fault);
        },
        over: over.resolve,
      });
    } catch (error) {
      throw error instanceof PairingRefusedError ? new CommandFailedError(error.message) : error;
    }
  };
  // Before it is open, as nothing would close it again if this fails.
  const relay = await relayReached(terminal, where);
  const pairing = open();
  const cancel = (): void => {
    pairing.cancel();
  };
  terminal.gone.addEventListener('abort', cancel);
  terminal.say(invite(type, pairingLink.write({ relay, key, secret: pairing.secret })));
  terminal.say(
    `It goes through the relay ${relay}\nIt works once, for ten minutes. Ctrl-C ends it.`,
  );
  const outcome = await over.promise;
  terminal.gone.removeEventListener('abort', cancel);
  if (outcome.type === 'ended') {
    throw new CommandFailedError(`nobody was let in: ${whyEnded[outcome.why]}.`);
  }
  terminal.say(`It is a member now. Its id is ${outcome.id}`);
};
