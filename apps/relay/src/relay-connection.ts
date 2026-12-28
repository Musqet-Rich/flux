import type { hostProof, HostQuestion, ToRelay } from '@flux/protocol';
import { relayMessage } from '@flux/protocol';

import type { Member, Rooms } from './create-rooms.ts';
import type { Ending, Peer } from './peer.ts';

export interface ConnectionOptions {
  room: string;
  address: string;
  peer: Peer;
  rooms: Rooms;
  // Asks a host to prove its key, or gives nothing if the key is not the room's.
  askHost: typeof hostProof.ask;
  // How long it may take to join.
  joinMs: number;
}

// While `checking`, the relay is working something out and the other side has nothing to say.
type Stage =
  | { is: 'new' | 'checking' | 'over' }
  | { is: 'proving'; question: HostQuestion }
  | { is: 'joined'; member: Member };

// One connection from its first message to its end. Text is control and binary is data. Whatever
// goes wrong ends this connection and touches no other.
export class RelayConnection {
  #stage: Stage = { is: 'new' };
  readonly #options: ConnectionOptions;
  // What the room gets. When the room ends the connection, nothing more may come from it either,
  // however long the other side takes to close.
  readonly #member: Peer;
  readonly #tooLate: NodeJS.Timeout;

  constructor(options: ConnectionOptions) {
    this.#options = options;
    this.#member = {
      ...options.peer,
      end: (why) => {
        this.#end(why);
      },
      cut: () => {
        this.onClose();
        options.peer.cut();
      },
    };
    this.#tooLate = setTimeout(() => {
      this.#end('refused');
    }, options.joinMs);
  }

  onData(data: Uint8Array<ArrayBuffer>): void {
    if (this.#stage.is === 'over') return;
    const why = this.#stage.is === 'joined' ? this.#stage.member.receive(data) : 'malformed';
    if (why !== undefined) this.#end(why);
  }

  onText(text: string): void {
    const stage = this.#stage;
    if (stage.is === 'over') return;
    const reading = relayMessage.toRelay(text);
    if (!reading.ok) {
      // Once joined, one that is longer or has another shape may be from a later 3.x, and is
      // ignored like one of an unknown type. What is not even JSON is from no version.
      const isLater = reading.refusal === 'bad_shape' || reading.refusal === 'too_long';
      if (stage.is !== 'joined' || !isLater) this.#end('malformed');
      return;
    }
    const message = reading.value;
    if (message.type === 'unknown') return;
    if (stage.is === 'new') this.#onFirst(message);
    else if (stage.is === 'proving' && message.type === 'proof') {
      void this.#takeProof(stage.question, message.proof);
    } else if (stage.is === 'joined' && message.type === 'drop') stage.member.drop(message.guest);
  }

  // Out of the room at once.
  onClose(): void {
    clearTimeout(this.#tooLate);
    const stage = this.#stage;
    this.#stage = { is: 'over' };
    if (stage.is === 'joined') stage.member.leave();
  }

  #end(why: Ending): void {
    this.onClose();
    this.#options.peer.end(why);
  }

  #refuse(error: string): void {
    this.#options.peer.send(JSON.stringify({ ok: false, error }));
    this.#end('refused');
  }

  #enter(member: Member): void {
    clearTimeout(this.#tooLate);
    this.#stage = { is: 'joined', member };
  }

  #onFirst(message: ToRelay): void {
    if (message.type === 'other_version') this.#refuse('bad_version');
    else if (message.type !== 'join') this.#end('malformed');
    else if (message.role === 'guest') this.#joinAsGuest();
    else void this.#askForProof(message.key);
  }

  #joinAsGuest(): void {
    const { rooms, room, address } = this.#options;
    const result = rooms.joinGuest(room, address, this.#member);
    if (result.ok) this.#enter(result.member);
    else this.#refuse(result.error);
  }

  async #askForProof(key: string): Promise<void> {
    const { askHost, room, peer } = this.#options;
    const question = await this.#check(askHost(room, key));
    if (this.#isOver()) return;
    if (question === undefined) {
      this.#refuse('bad_key');
      return;
    }
    this.#stage = { is: 'proving', question };
    peer.send(JSON.stringify({ prove: question.prove }));
  }

  // One attempt per connection.
  async #takeProof(question: HostQuestion, proof: string): Promise<void> {
    const { rooms, room, address } = this.#options;
    const isRight = await this.#check(question.check(proof));
    if (this.#isOver()) return;
    if (isRight === true) this.#enter(rooms.joinHost(room, address, this.#member));
    else this.#refuse('bad_proof');
  }

  // A key or proof on which the arithmetic fails is a wrong one.
  async #check<T>(step: Promise<T>): Promise<T | undefined> {
    this.#stage = { is: 'checking' };
    try {
      return await step;
    } catch {
      return undefined;
    }
  }

  // The connection may have closed while the relay was working.
  #isOver(): boolean {
    return this.#stage.is === 'over';
  }
}
