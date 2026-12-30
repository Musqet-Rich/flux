import type { KeyPair } from '@flux/protocol';
import { memberId } from '@flux/protocol';

import type { Answer, Member, Question, Removal, Removed, Who } from '../connection/seam.ts';
import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import { askToStay } from './ask-to-stay.ts';
import { KeepError, type KeepErrorCode } from './keep-error.ts';
import type { Kept, Own } from './kept-home.ts';
import { keptHome } from './kept-home.ts';
import type { Box } from './member-list.ts';
import { memberList } from './member-list.ts';
import { operatorWords } from './operator-words.ts';
import { readRecords } from './read-records.ts';
import type { Shelf } from './shelf.ts';

const { deadKey, isKept, pairOf } = keptHome;

// Why what was read right after a pairing is of no use. Only a browser that gives something back
// without the key has lost it: nothing was cleared away, and a whole pair, perhaps of another tab,
// did not work.
const whyUseless = (there: unknown): KeepErrorCode => {
  if (there === undefined) return 'no_storage';
  return isKept(there) ? 'damaged' : 'loses_key';
};

// This app's key, and what it knows of the network, kept from one visit to the next. Two tabs have
// one key. Each keeps to what it read at its start and adds what it learns, so neither undoes what
// the other wrote.
export class Home {
  readonly #shelf: Shelf;
  readonly #members = watched<readonly Member[]>([]);
  readonly #questions = watched<readonly Question[]>([]);
  readonly #removals = watched<readonly Removed[]>([]);
  // Those of them that a box has answered for since the page was opened.
  #known: ReadonlySet<string> = new Set();
  readonly #hearAnswers = new Set<() => void>();
  readonly #pair: KeyPair;
  #kept: Kept;
  #heard: Readonly<Record<string, number>> = {};
  // The app's own member id.
  readonly id: string;

  private constructor(shelf: Shelf, kept: Kept, pair: KeyPair, id: string) {
    this.#shelf = shelf;
    this.#kept = kept;
    this.#pair = pair;
    this.id = id;
    this.#show();
  }

  // Nothing if this browser has never been paired. Fails with a `KeepError`.
  static async open(shelf: Shelf): Promise<Home | undefined> {
    const kept = await shelf.read();
    if (kept === undefined) return undefined;
    const home = await Home.#from(shelf, kept);
    if (home === undefined) throw new KeepError('damaged');
    return home;
  }

  static async #from(shelf: Shelf, kept: unknown): Promise<Home | undefined> {
    if (!isKept(kept)) return undefined;
    const pair = await pairOf(kept);
    return pair && new Home(shelf, kept, pair, await memberId.of(pair.publicKey));
  }

  // Keeps what a pairing brought, in place of `before`: the public key that the person agreed to give
  // up, if there was one. If there is another by now, from another tab, that one stays and is given
  // back. What is given back was read from the browser again: some take a key and lose it.
  static async keep(
    shelf: Shelf,
    { pair, relay, box }: Own,
    before?: string,
    dead?: string,
  ): Promise<Home> {
    const fresh: Kept = { pair, relay, box, records: [], turns: [box.id], removedBy: [] };
    if (!isKept(fresh)) throw new KeepError('no_key');
    // `dead`: one that did not work when the pairing began. If it still does not, it is none, or this
    // browser could never be paired again. One that fails only now may be of another tab, and work.
    const isDead = dead !== undefined && (await deadKey(await shelf.read())) === dead;
    const given = new Set([before, isDead ? dead : undefined]);
    await shelf.change((now) => (isKept(now) && !given.has(now.pair.publicKey) ? now : fresh));
    const there = await shelf.read();
    const home = await Home.#from(shelf, there);
    if (home === undefined) throw new KeepError(whyUseless(there));
    // Not waited for: a browser may ask the person first, and the key is kept either way.
    void askToStay();
    return home;
  }

  get own(): Own {
    const { relay, box } = this.#kept;
    return { pair: this.#pair, relay, box };
  }

  // Everyone in the network, as far as it is believed.
  get members(): Watched<readonly Member[]> {
    return this.#members;
  }

  // What the operator is to be asked about them.
  get questions(): Watched<readonly Question[]> {
    return this.#questions;
  }

  // Whom the operator has removed here.
  get removals(): Watched<readonly Removed[]> {
    return this.#removals;
  }

  // Whether work may be given to it now, as far as that hangs on the operator's answers.
  mayWork(box: string): boolean {
    return operatorWords.mayWork(this.#kept, this.id)(box);
  }

  // The boxes to call, in their order, and after them those that would get no work now. None that is
  // named as removed, and none that has said that this app was.
  boxes(): Box[] {
    const { records, box, removedBy } = this.#kept;
    const listed = memberList.fullBoxes(records, operatorWords.vouchedOf(this.#kept, this.id));
    // Until there is a list with the box of the pairing in it, that box is known from the link.
    const all = memberList.names(records, box.id) ? listed : [box, ...listed];
    const mayWork = operatorWords.mayWork(this.#kept, this.id);
    return keptHome
      .inOrder(
        this.#kept,
        all.filter(({ id }) => !removedBy.includes(id)),
      )
      .toSorted((a, b) => Number(mayWork(b.id)) - Number(mayWork(a.id)));
  }

  // Boxes that are named as removed, though it may be a lie. To be asked for their list, and for
  // nothing else.
  inDispute(): Box[] {
    const { records, removedBy } = this.#kept;
    return memberList
      .inDispute(records, operatorWords.vouchedOf(this.#kept, this.id))
      .filter(({ id }) => !removedBy.includes(id));
  }

  // Whether a box has said that this app was removed, and there is no other to ask, nor one that an
  // answer of the operator could bring back.
  isRemoved(): boolean {
    const { removedBy } = this.#kept;
    if (removedBy.length === 0 || this.boxes().length > 0) return false;
    return operatorWords
      .questions(this.#kept, this.id)
      .every(({ member }) => member.type !== 'full' || removedBy.includes(member.id));
  }

  // The boxes that said so, by what they call themselves.
  saidRemoved(): Who[] {
    return this.#kept.removedBy.map((id) => operatorWords.whoIs(this.#kept, this.id, id));
  }

  // The list for a box, each record as it came.
  toPassOn(): string[] {
    return memberList.toPassOn(this.#kept.records, operatorWords.vouchedOf(this.#kept, this.id));
  }

  // Records from a box. They count at once, and are kept as soon as the browser has done it.
  async take(texts: readonly string[], from: string): Promise<void> {
    if (texts.length === 0) return;
    const brought = await readRecords(texts);
    this.#change((kept) => keptHome.took(kept, brought, from));
  }

  // When the box in reach first heard of each member, by its own clock.
  heard(times: Readonly<Record<string, number>>): void {
    this.#heard = times;
    this.#show();
  }

  // Work could go to it.
  used(box: string): void {
    if (this.#kept.turns[0] === box) return;
    this.#change((kept) => keptHome.toFront(kept, box));
  }

  // It was called, and the call ended before work could go. Also after a reload the others are called
  // before it.
  hadTurn(box: string): void {
    if (this.#kept.turns.at(-1) === box) return;
    this.#change((kept) => keptHome.toBack(kept, box));
  }

  // The box said that this app was removed. That is for good: whoever comes back has a new key.
  removed(by: string): void {
    this.#change((kept) => ({
      ...kept,
      removedBy: [...new Set([...kept.removedBy, by])],
    }));
  }

  // The operator's answers. What they write goes to a box as any other record does.
  answer(answer: Answer): void {
    const time = Date.now();
    this.#change((kept) => operatorWords.answered(kept, this.id, answer, time));
    for (const heard of this.#hearAnswers) heard();
  }

  // Several at once, and what is to stay with them.
  remove(removal: Removal): void {
    const time = Date.now();
    this.#change((kept) => operatorWords.removedAll(kept, this.id, removal, time));
    for (const heard of this.#hearAnswers) heard();
  }

  // A box in reach has these removals on its list.
  known(members: readonly string[]): void {
    this.#known = new Set([...this.#known, ...members]);
    this.#show();
  }

  // Called after each answer, until what is given back is called.
  onAnswer(heard: () => void): () => void {
    this.#hearAnswers.add(heard);
    return () => {
      this.#hearAnswers.delete(heard);
    };
  }

  // What the operator has said on this app, for the box that it is connected to. A member that is
  // kept is added anew through that box, if the operator has vouched for it (3-security, 2.4).
  words(through: string): string[] {
    const time = Date.now();
    const next = (kept: Kept): Kept => operatorWords.keptThrough(kept, this.id, through, time);
    if (next(this.#kept) !== this.#kept) this.#change(next);
    return this.#kept.records.flatMap(({ text, by }) => (by.includes(this.id) ? [text] : []));
  }

  // Takes up what another tab has learnt or was answered. That tab tells nobody, so this is for when
  // somebody looks at this one again.
  async reread(): Promise<void> {
    try {
      const there = await this.#shelf.read();
      if (!isKept(there) || there.pair.publicKey !== this.#pair.publicKey) return;
      this.#kept = keptHome.joined(this.#kept, there);
    } catch {
      // It goes on with what it knows.
      return;
    }
    this.#show();
    for (const heard of this.#hearAnswers) heard();
  }

  #change(next: (kept: Kept) => Kept): void {
    this.#kept = next(this.#kept);
    this.#show();
    void this.#store(next);
  }

  async #store(next: (kept: Kept) => Kept): Promise<void> {
    const mine = this.#pair.publicKey;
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
    const { records } = this.#kept;
    const vouched = operatorWords.vouchedOf(this.#kept, this.id);
    this.#members.set(memberList.members(records, vouched, this.#heard));
    this.#removals.set(operatorWords.removedBy(this.#kept, this.id, this.#known));
    // To one that was removed itself nobody listens any more.
    this.#questions.set(this.isRemoved() ? [] : operatorWords.questions(this.#kept, this.id));
  }
}
