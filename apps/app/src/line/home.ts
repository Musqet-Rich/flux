import type { KeyPair } from '@flux/protocol';
import { ids, keyPair, memberId } from '@flux/protocol';

import type { Member } from '../connection/seam.ts';
import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import { askToStay } from './ask-to-stay.ts';
import { KeepError } from './keep-error.ts';
import type { Box, HeldRecord } from './member-list.ts';
import { memberList } from './member-list.ts';
import { readRecords } from './read-records.ts';
import type { Shelf, Trial } from './shelf.ts';
import { turns } from './turns.ts';

// What this browser profile is in the network. A new key means a new one of all of it.
export interface Own {
  pair: KeyPair;
  // Scheme, host and port of the relay.
  relay: string;
  // The box it was paired at.
  box: Box;
}

interface Kept extends Own {
  records: readonly HeldRecord[];
  // The boxes in the order in which they are called (`turns.ts`).
  turns: readonly string[];
  // The boxes that said that this app was removed.
  removedBy: readonly string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((one) => typeof one === 'string');

// A key that can be copied out, or that cannot be used, is none.
const isPair = (value: unknown): value is KeyPair =>
  isRecord(value) &&
  ids.isKey(value['publicKey']) &&
  value['privateKey'] instanceof CryptoKey &&
  !value['privateKey'].extractable &&
  value['privateKey'].usages.includes('deriveBits');

const isBox = (value: unknown): value is Box =>
  isRecord(value) && ids.isMember(value['id']) && ids.isKey(value['key']);

const isHeld = (value: unknown): value is HeldRecord =>
  isRecord(value) && typeof value['text'] === 'string' && isStrings(value['by']);

const isKept = (value: unknown): value is Kept =>
  isRecord(value) &&
  isPair(value['pair']) &&
  typeof value['relay'] === 'string' &&
  isBox(value['box']) &&
  Array.isArray(value['records']) &&
  value['records'].every((one) => isHeld(one)) &&
  isStrings(value['turns']) &&
  isStrings(value['removedBy']);

// This app's key, and what it knows of the network, kept from one visit to the next. Two tabs have
// one key. Each keeps to what it read at its start and adds what it learns, so neither undoes what
// the other wrote.
export class Home {
  readonly #shelf: Shelf;
  readonly #members = watched<readonly Member[]>([]);
  #kept: Kept;
  #heard: Readonly<Record<string, number>> = {};
  // The app's own member id.
  readonly id: string;

  private constructor(shelf: Shelf, kept: Kept, id: string) {
    this.#shelf = shelf;
    this.#kept = kept;
    this.id = id;
    this.#show();
  }

  // Nothing if this browser has never been paired. Fails with a `KeepError`.
  static async open(shelf: Shelf): Promise<Home | undefined> {
    const kept = await shelf.read();
    if (kept === undefined) return undefined;
    if (!isKept(kept)) throw new KeepError('damaged');
    return new Home(shelf, kept, await memberId.of(kept.pair.publicKey));
  }

  // A key that cannot be copied out of this browser.
  static async makeKey(): Promise<KeyPair> {
    try {
      return await keyPair.make();
    } catch {
      throw new KeepError('no_key');
    }
  }

  // Whether this browser gives such a key back, before anybody is asked to let it in.
  static async tryKeeping(trial: Trial, pair: KeyPair): Promise<void> {
    if (!isPair(await trial(pair))) throw new KeepError('loses_key');
  }

  // Keeps what a pairing brought, in place of `before`: the public key that the person agreed to give
  // up, if there was one. If there is another by now, from another tab, that one stays and is given
  // back. What is given back was read from the browser again: some take a key and lose it.
  static async keep(shelf: Shelf, own: Own, before?: string): Promise<Home> {
    const { pair, relay, box } = own;
    const fresh: Kept = { pair, relay, box, records: [], turns: [box.id], removedBy: [] };
    if (!isKept(fresh)) throw new KeepError('no_key');
    await shelf.change((now) => (isKept(now) && now.pair.publicKey !== before ? now : fresh));
    const back = await shelf.read();
    if (!isKept(back)) throw new KeepError('loses_key');
    // Not waited for: a browser may ask the person first, and the key is kept either way.
    void askToStay();
    return new Home(shelf, back, await memberId.of(back.pair.publicKey));
  }

  get own(): Own {
    return this.#kept;
  }

  // Everyone in the network, as far as it is believed.
  get members(): Watched<readonly Member[]> {
    return this.#members;
  }

  // The boxes to call, in their order. None that is named as removed, and none that has said that this
  // app was.
  boxes(): Box[] {
    const { records, box, removedBy } = this.#kept;
    const listed = memberList.fullBoxes(records, box.id);
    // Until there is a list with the box of the pairing in it, that box is known from the link.
    const all = memberList.names(records, box.id) ? listed : [box, ...listed];
    return turns.inOrder(
      this.#kept.turns,
      all.filter(({ id }) => !removedBy.includes(id)),
    );
  }

  // Boxes that are named as removed, though it may be a lie. To be asked for their list, and for
  // nothing else.
  inDispute(): Box[] {
    const { records, removedBy } = this.#kept;
    return memberList.inDispute(records).filter(({ id }) => !removedBy.includes(id));
  }

  // Whether a box has said that this app was removed, and there is no other to ask.
  isRemoved(): boolean {
    return this.#kept.removedBy.length > 0 && this.boxes().length === 0;
  }

  // The list for a box, each record as it came.
  toPassOn(): string[] {
    return memberList.toPassOn(this.#kept.records, this.#kept.box.id);
  }

  // Records from a box. They count at once, and are kept as soon as the browser has done it.
  async take(texts: readonly string[], from: string): Promise<void> {
    if (texts.length === 0) return;
    const brought = await readRecords(texts);
    this.#change((kept) => {
      const records = memberList.take(kept.records, brought, from);
      return { ...kept, records, turns: turns.joined(kept.turns, memberList.toldOf(records)) };
    });
  }

  // When the box in reach first heard of each member, by its own clock.
  heard(times: Readonly<Record<string, number>>): void {
    this.#heard = times;
    this.#show();
  }

  // Work could go to it.
  used(box: string): void {
    if (this.#kept.turns[0] === box) return;
    this.#change((kept) => ({ ...kept, turns: turns.toFront(kept.turns, box) }));
  }

  // It was called, and the call ended before work could go. Also after a reload the others are called
  // before it.
  hadTurn(box: string): void {
    if (this.#kept.turns.at(-1) === box) return;
    this.#change((kept) => ({ ...kept, turns: turns.toBack(kept.turns, box) }));
  }

  // The box said that this app was removed. That is for good: whoever comes back has a new key.
  removed(by: string): void {
    this.#change((kept) => ({
      ...kept,
      removedBy: [...new Set([...kept.removedBy, by])],
    }));
  }

  #change(next: (kept: Kept) => Kept): void {
    this.#kept = next(this.#kept);
    this.#show();
    void this.#store(next);
  }

  async #store(next: (kept: Kept) => Kept): Promise<void> {
    const mine = this.#kept.pair.publicKey;
    try {
      // Another tab may have been paired anew. What was learnt with the old key is not for that one.
      await this.#shelf.change((now) =>
        isKept(now) && now.pair.publicKey === mine ? next(now) : now,
      );
    } catch {
      // A full disk, say. It is known until the page is closed, and any box tells it again.
    }
  }

  #show(): void {
    const { records, box } = this.#kept;
    this.#members.set(memberList.members(records, box.id, this.#heard));
  }
}
