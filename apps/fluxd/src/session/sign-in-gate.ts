import type { SessionState } from '@flux/protocol';
import { isDeepStrictEqual } from 'node:util';

import type { AgreedSignIn, TurnEnded } from '../agent/agent.ts';
import { type BoxAccounts, boxAccounts } from './box-accounts.ts';
import { isStillAgreed } from './is-still-agreed.ts';
import { judgeSignIn, type Payer, type SignInVerdict } from './judge-sign-in.ts';
import { keptAccount } from './kept-account.ts';
import { type Looked, lookAtSignIn } from './look-at-sign-in.ts';
import type { SessionLog } from './session-log.ts';
import type { AgentHere, SessionParts } from './session-parts.ts';

export type { Looked };

const minute = 60_000;
// Between two looks that nobody asked for, and the least time that an account counts as out.
const pause = 5 * minute;
// By so much the tries of two sessions can lie apart (5-accounts, 3.4).
const spread = minute;
// So long after its time an account is tried, as two clocks are never quite the same.
const margin = minute;
// After this long what was found may be something else by now.
const fresh = 1000;
const outWithoutReset = 30 * minute;

export type MayGo = Extract<SignInVerdict, { go: true }>;
export type MustWait = Exclude<SignInVerdict, MayGo>;

// What a look came to.
export interface Judged extends Pick<MayGo, 'agreed' | 'payer'> {
  readonly looked: Looked;
}

export interface Running {
  // What the agent that runs was started with, and who paid for its last turn.
  readonly agreed: AgreedSignIn;
  readonly payer: Payer;
  // It has left something running, or has yet to hear that this is over.
  readonly hasWork: boolean;
}

// Stands before every turn of a session: looks at who would pay, and lets it start only with what
// the person agreed to.
export class SignInGate {
  readonly #parts: SessionParts;
  readonly #here: AgentHere;
  readonly #log: SessionLog;
  readonly #accounts: BoxAccounts;
  // It did not let the last turn start, and there is no need to look before this changes.
  #shut: { readonly answers: number; readonly until: number } | undefined;
  // Always the same for a session.
  readonly #betweenTries: number;
  // The person was told that it does not try again by itself, and has said nothing since.
  isTryingOver = false;

  constructor(parts: SessionParts, here: AgentHere, log: SessionLog) {
    this.#parts = parts;
    this.#here = here;
    this.#log = log;
    this.#accounts = boxAccounts(parts.log, parts.box, parts.now);
    this.#betweenTries = pause - log.part * spread;
  }

  // The service failed a moment ago. Each session tries it again by itself, in its own time
  // (5-accounts, 3.4).
  get isPausing(): boolean {
    const passed = this.#parts.now() - (this.#log.state()?.turn?.ended ?? 0);
    // Below zero if the clock was put back meanwhile.
    return this.#isOut && passed >= 0 && passed < this.#betweenTries;
  }

  // A turn that failed for the service was the last, and no try has worked since.
  get #isOut(): boolean {
    const { run, why } = this.#log.state() ?? {};
    const isWaiting = run === 'waiting_for_account' || (run === 'needs_you' && !this.isTryingOver);
    return isWaiting && why === 'service';
  }

  // Whether a time that something waited for is over by now.
  get isTimeUp(): boolean {
    if (this.#shut) return this.#parts.now() >= this.#shut.until;
    return this.#isOut && !this.isPausing;
  }

  // `again`: somebody asked for it.
  isDue(again: boolean): boolean {
    if (this.isPausing) return false;
    if (again || this.#shut === undefined) return true;
    const now = this.#parts.now();
    return now >= this.#shut.until || this.#answers() !== this.#shut.answers;
  }

  // Never rejects. What is in the log counts only once this is known, as it can change meanwhile.
  look(): Promise<Looked> {
    const folder = this.#log.state()?.folder ?? this.#parts.reposFolder;
    return lookAtSignIn(this.#here, folder, this.#parts);
  }

  judge({ found, isUnusable }: Looked, running?: Running): SignInVerdict {
    const { log, box } = this.#parts;
    const accounts = this.#accounts;
    const account = running && keptAccount.of({ log, accounts }, running.payer, running.hasWork);
    const kept = running && account !== undefined ? { ...running, account } : undefined;
    const verdict = judgeSignIn(
      { log, box, accounts },
      isUnusable === true ? 'unusable' : found,
      kept,
    );
    this.#shut = undefined;
    return verdict;
  }

  // Whether the same would pay as at the look. That is asked again if it was a while ago, as when the
  // old process took its time to end: somebody may have signed in to something else meanwhile.
  async isSame({ agreed, payer, looked }: Judged): Promise<boolean> {
    const age = this.#parts.now() - looked.at;
    // Below zero if the clock was put back meanwhile.
    if (age >= 0 && age <= fresh) return true;
    const verdict = this.judge(await this.look());
    return verdict.go && isDeepStrictEqual([verdict.agreed, verdict.payer], [agreed, payer]);
  }

  // Whether what a process was started with, and who paid for its last turn, is still what the
  // person wants. By the log alone.
  isStillAgreed({ agreed, payer, hasWork }: Running): boolean {
    const { log, box } = this.#parts;
    return isStillAgreed({ log, box, accounts: this.#accounts }, agreed, payer, hasWork);
  }

  // What is written of who pays for anything but a turn. Only the end of a turn says whether one that was
  // refused works again or not, so until then it stands as it did.
  beforeItWorks({ payer, entries }: Pick<MayGo, 'payer' | 'entries'>): MayGo['entries'] {
    const { account } = payer;
    if (account === undefined || !this.#accounts.wasRefused(account)) return entries;
    return entries.filter(({ kind }) => kind !== 'account.state');
  }

  // Only of a subscription is it known that a further turn costs nothing.
  mayCost({ account, found }: Payer): boolean {
    if (found !== undefined || account === undefined) return true;
    return !keptAccount.isSubscription(this.#parts.log, account);
  }

  // It let no turn start, and why is written down.
  shut(): void {
    const now = this.#parts.now();
    const isBack = (this.#accounts.outUntil() ?? 0) + margin;
    const until = isBack > now ? Math.min(isBack, now + pause) : now + pause;
    this.#shut = { answers: this.#answers(), until };
  }

  // What the agent says of a setting that changed before it was ready has only its name. This adds
  // the files that it was found in.
  static placed(message: string, { found }: Looked): string {
    const files = (found?.others ?? [])
      .filter(({ name }) => message.startsWith(`${name} `))
      .flatMap(({ file }) => file ?? []);
    return files.length === 0 ? message : `${message} (${files.join(', ')})`;
  }

  // What the end of a turn says about who paid for it. Only one that was refused shuts the gate.
  ended(
    event: TurnEnded,
    { account, found }: Payer,
  ): { state?: Partial<SessionState>; entries: MayGo['entries'] } {
    if (event.how !== 'out' || event.why === 'service') return { entries: [] };
    this.shut();
    const now = this.#parts.now();
    const until = Math.max(event.resetsAt ?? now + outWithoutReset, now + pause);
    // One that is over already, as by a clock that is ahead, says nothing.
    const resets = (event.resetsAt ?? 0) > now ? (event.resetsAt ?? null) : null;
    // Before it is out, as nothing is written of one that is.
    if (account !== undefined) this.#parts.accountUse.writeNow(account);
    const refused = (id: string): MayGo['entries'] =>
      event.why === 'signed-out'
        ? this.#accounts.signedOut(id)
        : [this.#accounts.ranOut(id, until, { why: event.why, resets })];
    return {
      entries: account === undefined ? [] : refused(account),
      // Nobody but the person can say what is to pay in its place.
      ...(found && { state: { run: 'needs_you', why: 'sign_in', foundSignIns: [found] } }),
    };
  }

  // Grows with each choice the operator makes for this box. What the box is called is none.
  #answers(): number {
    const ours = `box/${this.#parts.box}/`;
    return this.#parts.log
      .values('setting')
      .filter(({ body }) => body.name.startsWith(ours) && body.name !== `${ours}name`)
      .reduce((highest, { stamp }) => Math.max(highest, stamp), 0);
  }
}
