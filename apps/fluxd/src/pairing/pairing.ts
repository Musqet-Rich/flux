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
import type { News } from '../members/member-news.ts';
import type { Members } from '../members/members.ts';
import { NotStoredError } from '../members/not-stored-error.ts';
import { askAbout } from './ask-about.ts';
import type { Line, Stranger } from './line.ts';
import type { Outcome, PairingScreen, Question, WhyEnded } from './pairing-screen.ts';
import { whyNotAdded } from './why-not-added.ts';

export interface Joined {
  id: string;
  line: Line;
  channel: SecureChannel;
}

export interface PairingOptions {
  own: KeyPair;
  members: Members;
  // There is a new member. `news.for(id)` is what goes to each connected member, if anything.
  tell: (news: News) => void;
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
  async approve(question: Question['id']): Promise<void> {
    const stage = this.#stage;
    if (stage.is !== 'asking' || stage.question.id !== question) return;
    // From here on it is let in, also if its connection closes: it is known by its key then.
    this.#stage = { ...stage, is: 'approving' };
    const { key, name } = stage.candidate;
    let news: News;
    try {
      news = await this.#options.members.add({ key, type: this.#type, name });
    } catch (error) {
      if (error instanceof NotStoredError) {
        // These count all the same, so everybody has to hear of them.
        const { removals } = error;
        this.#options.tell({ isEmpty: removals.length === 0, for: () => [...removals] });
      }
      const why = whyNotAdded(error);
      this.#end(why ?? 'not_stored');
      if (why === undefined) throw error;
      return;
    }
    try {
      this.#options.tell(news);
      await this.#letIn(stage.guest);
    } finally {
      // It is a member now, whatever went wrong with its line or with telling others.
      this.#over(stage.question.member);
    }
  }

  refuse(question: Question['id']): void {
    const stage = this.#stage;
    if (stage.is === 'asking' && stage.question.id === question) this.#end('refused');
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
      try {
        guest.line.send(answered.hello);
      } catch {
        this.#drop(guest);
      }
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
    const question = askAbout(candidate, { member: guest.caller.id, type: this.#type });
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
      // It may have left meanwhile, or been removed. Nothing is waited for from here to `joined`.
      if (!this.#guests.has(guest) || !this.#isServed(caller.id)) return;
      for (const frame of frames) line.send(frame);
    } catch {
      this.#drop(guest);
      return;
    }
    this.#options.joined({ id: caller.id, line, channel });
    // Not ours any more, so it stays open.
    this.#guests.delete(guest);
    this.#over(caller.id);
  }

  #isServed(id: string): boolean {
    return this.#options.members.standing(id) === 'served';
  }

  // Once it is stored. It may have been removed since, and then it did not join.
  #over(id: string): void {
    if (this.#isServed(id)) this.#finish({ type: 'joined', id });
    else this.#end(this.#options.members.standing(id) === 'dispute' ? 'in_dispute' : 'removed');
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
