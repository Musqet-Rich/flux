import type { SessionState } from '@flux/protocol';

import type { AgreedSignIn, SignInFound, TurnEnded } from '../agent/agent.ts';
import { NoSignInAnswerError } from '../agent/no-sign-in-answer-error.ts';
import type { Draft } from '../log/log-store.ts';
import { type BoxAccounts, boxAccounts } from './box-accounts.ts';
import { isStillAgreed } from './is-still-agreed.ts';
import { judgeSignIn, type Payer, type SignInVerdict } from './judge-sign-in.ts';
import { keptAccount } from './kept-account.ts';
import type { SessionLog } from './session-log.ts';
import type { AgentHere, SessionParts } from './session-parts.ts';

const minute = 60_000;
// Between two looks that nobody asked for, and the least time that an account counts as out.
const pause = 5 * minute;
const outWithoutReset = 30 * minute;

export type MayGo = Extract<SignInVerdict, { go: true }>;
export type MustWait = Exclude<SignInVerdict, MayGo>;

export interface Looked {
  readonly at: number;
  readonly found?: SignInFound;
  // Why there is no answer, if it is not just that the agent gave none.
  readonly trouble?: string;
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

  constructor(parts: SessionParts, here: AgentHere, log: SessionLog) {
    this.#parts = parts;
    this.#here = here;
    this.#log = log;
    this.#accounts = boxAccounts(parts.log, parts.box, parts.now);
  }

  // `again`: somebody asked for it.
  isDue(again: boolean): boolean {
    const { run, why, since } = this.#log.state() ?? {};
    const now = this.#parts.now();
    // Each session tries the service again by itself, in its own time (5-accounts, 3.4).
    if (run === 'waiting_for_account' && why === 'service' && now < (since ?? 0) + pause)
      return false;
    if (again || this.#shut === undefined) return true;
    return now >= this.#shut.until || this.#answers() !== this.#shut.answers;
  }

  // Never rejects. What is in the log counts only once this is known, as it can change meanwhile.
  async look(): Promise<Looked> {
    const folder = this.#log.state()?.folder ?? this.#parts.reposFolder;
    const { now } = this.#parts;
    try {
      const found = await this.#here.agent.signIn({ ...this.#parts.signIn(), folder });
      return { at: now(), found };
    } catch (error) {
      if (error instanceof NoSignInAnswerError) return { at: now() };
      return { at: now(), trouble: error instanceof Error ? error.message : String(error) };
    }
  }

  judge({ found }: Looked, running?: Running): SignInVerdict {
    const { log, box } = this.#parts;
    const accounts = this.#accounts;
    const account = running && keptAccount.of({ log, accounts }, running.payer, running.hasWork);
    const kept = running && account !== undefined ? { ...running, account } : undefined;
    const verdict = judgeSignIn({ log, box, accounts }, found, kept);
    this.#shut = undefined;
    return verdict;
  }

  // Whether what a process was started with, and who paid for its last turn, is still what the
  // person wants. By the log alone.
  isStillAgreed({ agreed, payer, hasWork }: Running): boolean {
    const { log, box } = this.#parts;
    return isStillAgreed({ log, box, accounts: this.#accounts }, agreed, payer, hasWork);
  }

  // It let no turn start, and why is written down.
  shut(): void {
    this.#shut = { answers: this.#answers(), until: this.#parts.now() + pause };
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
  ): { state?: Partial<SessionState>; entries: Draft[] } {
    if (event.how !== 'out' || event.why === 'service') return { entries: [] };
    this.shut();
    const now = this.#parts.now();
    const until = Math.max(event.resetsAt ?? now + outWithoutReset, now + pause);
    const refused = (id: string): Draft[] =>
      event.why === 'signed-out'
        ? this.#accounts.signedOut(id)
        : [this.#accounts.ranOut(id, until)];
    return {
      entries: account === undefined ? [] : refused(account),
      // Nobody but the person can say what is to pay in its place.
      ...(found && { state: { run: 'needs_you', why: 'sign_in', foundSignIns: [found] } }),
    };
  }

  // Grows with each choice the operator makes for this box.
  #answers(): number {
    const ours = `box/${this.#parts.box}/`;
    return this.#parts.log
      .values('setting')
      .filter(({ body }) => body.name.startsWith(ours))
      .reduce((highest, { stamp }) => Math.max(highest, stamp), 0);
  }
}
