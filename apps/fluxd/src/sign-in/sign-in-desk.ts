import type { Agent } from '../agent/agent.ts';
import type { ErrorCode, FrameError } from '@flux/protocol';
import { signInAsks } from '@flux/protocol';
import { randomUUID } from 'node:crypto';

import type { Answered, Methods, ReadsFrom } from '../answers/reading.ts';
import { refusal } from '../answers/refusal.ts';
import { typeOf } from '../members/type-of.ts';
import { type AccountFolder, newAccountFolder } from './new-account-folder.ts';
import { type NoSignIn, SignIn } from './sign-in.ts';
import type { SignInLimits } from './sign-in-limits.ts';
import { signInLimits } from './sign-in-limits.ts';

export interface SignInDeskOptions extends Pick<ReadsFrom, 'members' | 'now'> {
  // The data folder.
  readonly folder: string;
  readonly env: Readonly<Record<string, string>>;
  // The agent that a sign-in is for, if it is on this box.
  readonly signsIn: () => Agent | undefined;
  readonly limits?: SignInLimits;
}

interface Kept {
  readonly app: string;
  readonly id: string;
  readonly until: number;
  readonly one: SignIn;
}

type Said<M extends 'signin.begin' | 'signin.code'> = Exclude<Answered<M>, { later: unknown }>;

const notAllowed = refusal('not_allowed', 'only a paired app can sign in to an account');
const busy = refusal('busy', 'another device is signing in on this box');
const unknown = refusal('not_found', 'this box has no such sign-in');
const badCode = refusal('bad_code', 'that is not the whole code');

const reasons: Record<NoSignIn, readonly [ErrorCode, string]> = {
  no_agent: ['no_agent', 'Claude Code cannot be used on this box'],
  bad_link: ['bad_link', 'the address for signing in was not one of Anthropic'],
  refused: ['refused', 'the code was not accepted'],
  timed_out: ['timed_out', 'the sign-in took too long'],
  not_saved: ['not_saved', 'it cannot be told who is signed in after it'],
  failed: ['failed', 'the sign-in ended too early'],
  cancelled: ['not_found', 'the sign-in was cancelled'],
};

const no = (why: NoSignIn): { error: FrameError } => refusal(...reasons[why]);

const waiting = async ({ id, until, one }: Kept): Promise<Said<'signin.begin'>> => {
  const found = await one.link();
  return 'why' in found ? no(found.why) : { parts: [{ id, link: found.link, until }] };
};

const told = async (one: SignIn, code: string): Promise<Said<'signin.code'>> => {
  const end = await one.give(code);
  if (end === 'again') return badCode;
  return 'why' in end ? no(end.why) : { parts: [end] };
};

// Signing in to an account from an app (5-accounts, 3.1). One at a time, and only the app that began it
// gets its link, hands it the code and can cancel it. None of this is in a log, a file or a warning.
export class SignInDesk {
  readonly #options: SignInDeskOptions;
  readonly #limits: SignInLimits;
  // The last one stays, so that its app can ask again how it ended.
  #kept: Kept | undefined;
  // With those that were ended and are not gone yet.
  readonly #all = new Set<SignIn>();

  constructor(options: SignInDeskOptions) {
    this.#options = options;
    this.#limits = options.limits ?? signInLimits;
    options.members.watch(() => {
      if (this.#kept && !this.#mayAsk(this.#kept.app)) this.#kept.one.end('cancelled', true);
    });
  }

  // What the member with this id can ask. Another box gets the same answer to all of it.
  asks(member: string): Methods {
    const only =
      <P, A>(act: (params: P) => A) =>
      (params: P): A | typeof notAllowed =>
        this.#mayAsk(member) ? act(params) : notAllowed;
    return {
      'signin.begin': only(() => this.#begin(member)),
      'signin.now': only(() => this.#now(member)),
      'signin.code': only(({ id, code }) => {
        const one = this.#mine(member, id);
        if (one === undefined) return unknown;
        return signInAsks.isCode(code) ? { later: told(one, code) } : badCode;
      }),
      'signin.cancel': only(({ id }) => {
        const one = this.#mine(member, id);
        one?.end('cancelled');
        return one ? { parts: [{}] } : unknown;
      }),
    };
  }

  // Ends what there is at once.
  async close(): Promise<void> {
    await Promise.all([...this.#all].map((one) => one.close()));
  }

  #mayAsk(member: string): boolean {
    const { members } = this.#options;
    return typeOf(members, member) === 'app' && members.standing(member) === 'served';
  }

  #mine(app: string, id: string): SignIn | undefined {
    return this.#kept?.app === app && this.#kept.id === id ? this.#kept.one : undefined;
  }

  #running(): Kept | undefined {
    return this.#kept?.one.isOver === false ? this.#kept : undefined;
  }

  #begin(app: string): Answered<'signin.begin'> {
    const running = this.#running();
    if (running && running.app !== app) return busy;
    this.#kept = running ?? this.#new(app);
    return { later: waiting(this.#kept) };
  }

  #now(app: string): Answered<'signin.now'> {
    const running = this.#running();
    if (running === undefined) return { parts: [{}] };
    if (running.app !== app) return busy;
    return {
      later: waiting(running).then((found) => ('error' in found ? { parts: [{}] } : found)),
    };
  }

  #new(app: string): Kept {
    const { env, folder, now, signsIn } = this.#options;
    const newFolder = (): Promise<AccountFolder> => newAccountFolder(folder);
    const one = new SignIn({ agent: signsIn(), env, newFolder, limits: this.#limits });
    this.#all.add(one);
    void one.gone.then(() => this.#all.delete(one));
    return { app, id: randomUUID(), until: now() + this.#limits.whole, one };
  }
}
