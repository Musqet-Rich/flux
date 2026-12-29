import type { KeyPair, MemberType } from '@flux/protocol';

import type { Box } from '../src/open-box.ts';
import { openBox } from '../src/open-box.ts';
import type { Pairing } from '../src/pairing/pairing.ts';
import type { PairingDesk } from '../src/pairing/pairing-desk.ts';
import { pairingDesk } from '../src/pairing/pairing-desk.ts';
import type { Outcome, Question } from '../src/pairing/pairing-screen.ts';
import type { Phone, PhoneAt } from './phone.ts';
import { phone } from './phone.ts';
import type { Queue } from './queue.ts';
import { queue } from './queue.ts';

export interface World {
  box: Box;
  desk: PairingDesk;
  // What happened, in order.
  events: string[];
  joined: Parameters<PhoneAt['joined']>[0][];
  call: (as?: KeyPair) => Promise<Phone>;
  open: (type?: MemberType) => Opened;
}

export interface Opened {
  pairing: Pairing;
  secret: string;
  questions: Queue<Question>;
  over: Promise<Outcome>;
}

export const pairingWorld = async (folder: string): Promise<World> => {
  const box = await openBox(folder);
  const events: string[] = [];
  const members: World['joined'] = [];
  const desk = pairingDesk(box.id, {
    own: box.pair,
    members: box.members,
    tell: (news) => {
      events.push(`told ${news.for(box.id).length}`);
    },
  });
  const joined: PhoneAt['joined'] = (member) => {
    events.push('joined');
    members.push(member);
  };
  const open = (type: MemberType = 'app'): Opened => {
    const questions = queue<Question>();
    const over = Promise.withResolvers<Outcome>();
    const pairing = desk.open(type, {
      ask: (question) => {
        questions.put(question);
      },
      over: (outcome) => {
        events.push(`over ${outcome.type === 'ended' ? outcome.why : 'joined'}`);
        over.resolve(outcome);
      },
    });
    return { pairing, secret: pairing.secret, questions, over: over.promise };
  };
  const call = (as?: KeyPair): Promise<Phone> => phone({ box, desk, events, joined }, as);
  return { box, desk, events, joined: members, call, open };
};
