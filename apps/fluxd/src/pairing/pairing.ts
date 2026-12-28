import type {
  Answered,
  Caller,
  Candidate,
  KeyPair,
  MemberType,
  OpenPairing,
  SecureChannel,
} from '@flux/protocol';
import { openPairing } from '@flux/protocol';

import { listMessages } from '../members/list-messages.ts';
import type { Members } from '../members/members.ts';
import { NotStoredError } from '../members/not-stored-error.ts';
import { OtherTypeError } from '../members/other-type-error.ts';
import { RemovedMemberError } from '../members/removed-member-error.ts';
import { shownName } from '../members/shown-name.ts';
import type { Line, Stranger } from './line.ts';
import type { Outcome, PairingScreen, Question, WhyEnded } from './pairing-screen.ts';

export interface Joined {
  id: string;
  line: Line;
  channel: SecureChannel;
}

export interface PairingOptions {
  own: KeyPair;
  members: Members;
  // A new record, for every open connection.
  tell: (records: string[]) => void;
  // The newcomer has the member list, and its connection is one of a member from here on.
  joined: (member: Joined) => void;
  now?: () => number;
}

interface Guest {
  caller: Caller;
  line: Line;
  // Once it is answered.
  answered?: Answered;
  // It has sent what it may send before it is let through.
  hasSpoken: boolean;
  // Seconds since it called.
  age: number;
  // Frames that are not opened yet.
  waiting: number;
}

type Stage =
  | { is: 'open' | 'over' }
  | { is: 'asking' | 'approving'; guest: Guest; candidate: Candidate; question: Question };

// Who has not shown that it has the link by then is dropped (2-messages-versions, 2.2).
const mostSeconds = 10;
// Each side says something at least every 30 seconds (2-messages-versions, 2.3), or the newcomer
// would give up while the operator still compares. A type that nobody knows is ignored.
const saySomething = 25;
const stillHere = JSON.stringify({ type: 'wait' });
const mostWaiting = 16;

const whyNotAdded = (error: unknown): WhyEnded | undefined => {
  if (error instanceof OtherTypeError) return 'other_type';
  if (error instanceof RemovedMemberError) return 'removed';
  return error instanceof NotStoredError ? 'not_stored' : undefined;
};

// One pairing at a box, from its link to its end (3-security, 3.1). The five rules there are kept
// here and in `openPairing`: that one counts and checks, this one closes and asks.
export class Pairing {
  readonly #options: PairingOptions;
  readonly #type: MemberType;
  readonly #screen: PairingScreen;
  readonly #open: OpenPairing;
  readonly #guests = new Set<Guest>();
  readonly #clock: NodeJS.Timeout;
  #seconds = 0;
  #stage: Stage = { is: 'open' };

  constructor(options: PairingOptions, type: MemberType, screen: PairingScreen) {
    this.#options = options;
    this.#type = type;
    this.#screen = screen;
    this.#open = openPairing(options.own, options.now);
    // Every second and not once at the end: a timer stands still while the machine sleeps.
    this.#clock = setInterval(() => {
      this.#tick();
    }, 1000);
  }

  // For the link. Never to be logged.
  get secret(): string {
    return this.#open.secret;
  }

  get isOver(): boolean {
    return this.#stage.is === 'over';
  }

  // Somebody who is no member has called.
  take(caller: Caller, line: Line): Stranger {
    const guest: Guest = { caller, line, hasSpoken: false, age: 0, waiting: 0 };
    this.#guests.add(guest);
    void this.#answer(guest);
    return {
      data: (data) => {
        void this.#hear(guest, data);
      },
      gone: () => {
        this.#drop(guest);
      },
    };
  }

  // The operator compared the digits and they are the same.
  async approve(question: Question): Promise<void> {
    const stage = this.#stage;
    if (stage.is !== 'asking' || stage.question !== question) return;
    // From here on it is let in, also if its connection closes: it is known by its key then.
    this.#stage = { ...stage, is: 'approving' };
    const { key, name } = stage.candidate;
    let record: string;
    try {
      record = await this.#options.members.add({ key, type: this.#type, name });
    } catch (error) {
      const why = whyNotAdded(error);
      this.#end(why ?? 'not_stored');
      if (why === undefined) throw error;
      return;
    }
    const { id } = question;
    // Somebody who is not believed may say that it was removed.
    if (this.#options.members.standing(id) !== 'served') {
      this.#end('removed');
      return;
    }
    this.#options.tell([record]);
    await this.#letIn(stage.guest);
    this.#finish({ type: 'joined', id });
  }

  refuse(question: Question): void {
    const stage = this.#stage;
    if (stage.is === 'asking' && stage.question === question) this.#end('refused');
  }

  // Whoever opened it does not want it any more, or is gone. Too late once it is approved.
  cancel(): void {
    if (this.#stage.is !== 'approving') this.#end('cancelled');
  }

  async #answer(guest: Guest): Promise<void> {
    // Nobody is any more once the link is used.
    const answered = await this.#open.answer(guest.caller);
    if (answered?.type === 'secured' && this.#guests.has(guest)) {
      guest.answered = answered;
      guest.line.send(answered.hello);
      return;
    }
    this.#drop(guest);
    this.#look();
  }

  async #hear(guest: Guest, data: Uint8Array<ArrayBuffer>): Promise<void> {
    const { answered } = guest;
    const isWaited = 'guest' in this.#stage && this.#stage.guest === guest;
    // A stranger may say one thing, after it was answered.
    if (answered === undefined || (guest.hasSpoken && !isWaited) || guest.waiting >= mostWaiting) {
      this.#drop(guest);
      return;
    }
    guest.waiting += 1;
    guest.hasSpoken = true;
    try {
      const text = await answered.channel.open(data);
      // What the newcomer says while it waits is only a sign of life.
      if (!isWaited) await this.#check(guest, answered, text);
    } catch {
      this.#drop(guest);
    } finally {
      guest.waiting -= 1;
    }
  }

  async #check(guest: Guest, answered: Answered, text: string): Promise<void> {
    const candidate = await this.#open.check(answered, text);
    if (candidate === undefined) {
      this.#drop(guest);
      this.#look();
      return;
    }
    // It left while its proof was looked at, or the pairing has ended, and then this says no more.
    if (!this.#guests.has(guest)) {
      this.#end('newcomer_left');
      return;
    }
    const { digits, name, as } = candidate;
    const type = this.#type;
    const question: Question = Object.freeze({
      id: guest.caller.id,
      digits,
      name: shownName(name),
      type,
      isOdd: as !== undefined && (as === 'app') !== (type === 'app'),
    });
    this.#stage = { is: 'asking', guest, candidate, question };
    this.#seconds = 0;
    for (const other of this.#guests) if (other !== guest) this.#drop(other);
    this.#screen.ask(question);
  }

  async #letIn(guest: Guest): Promise<void> {
    const { caller, line, answered } = guest;
    if (answered === undefined) return;
    const { channel } = answered;
    try {
      const messages = listMessages(this.#options.members.listFor(caller.id));
      const frames = await Promise.all(messages.map((message) => channel.seal(message)));
      if (!this.#guests.has(guest)) return;
      for (const frame of frames) line.send(frame);
    } catch {
      this.#drop(guest);
      return;
    }
    // Not ours any more, so it stays open.
    this.#guests.delete(guest);
    this.#options.joined({ id: caller.id, line, channel });
  }

  #tick(): void {
    this.#seconds += 1;
    this.#look();
    const stage = this.#stage;
    if (stage.is === 'open') {
      for (const guest of this.#guests) {
        guest.age += 1;
        if (guest.age >= mostSeconds) this.#drop(guest);
      }
    } else if (stage.is === 'asking' && this.#seconds % saySomething === 0) {
      void this.#say(stage.guest);
    }
  }

  async #say(guest: Guest): Promise<void> {
    try {
      const frame = await guest.answered?.channel.seal(stillHere);
      if (frame !== undefined && this.#guests.has(guest)) guest.line.send(frame);
    } catch {
      this.#drop(guest);
    }
  }

  // Whether it has ended without anybody. `used` is no end: that one is being asked about.
  #look(): void {
    const why = this.#open.ended();
    if (this.#stage.is === 'open' && why !== undefined && why !== 'used') this.#end(why);
  }

  // Closes a line, if it is not closed yet.
  #drop(guest: Guest): void {
    if (!this.#guests.delete(guest)) return;
    guest.answered?.channel.close();
    guest.line.close();
    if (this.#stage.is === 'asking' && this.#stage.guest === guest) this.#end('newcomer_left');
  }

  #end(why: WhyEnded): void {
    this.#finish({ type: 'ended', why });
  }

  #finish(outcome: Outcome): void {
    if (this.#stage.is === 'over') return;
    this.#stage = { is: 'over' };
    clearInterval(this.#clock);
    for (const guest of this.#guests) this.#drop(guest);
    this.#screen.over(outcome);
  }
}
