import type { OfferedAgent, TestedWith } from '@flux/protocol';

// What fluxd needs from an agent, and nothing about which agent it is. The session runner sees
// only this file. An agent that cannot do something says so in `features`.

export interface AgentFeatures {
  // A message sent during a turn can be read in that turn. Without it, it waits for the next one.
  readonly steer: boolean;
  readonly compact: boolean;
  readonly permissionQuestions: boolean;
  // Left out, it is shown no pictures, and gets them as files like any other.
  readonly pictures?: PicturesTaken;
  // It never says `published`, so nobody knows of its pull requests.
  readonly isSilentOnRequests?: boolean;
}

// What a picture must be to be shown to the agent with a message. Any other would be refused, some
// only once it is part of the history, and then with every message after it.
export interface PicturesTaken {
  readonly kinds: readonly string[];
  // Of one, and of all with one message.
  readonly bytes: number;
  readonly together: number;
  // Of the longer side, in pixels.
  readonly side: number;
}

// `tested`: this release of Flux was tested with that version. One that was not can still work.
// `reason` is for the person, and `where` is the program that was tried. That is for this box only.
// `offers`: what it lists to somebody who is not signed in.
export type AgentCheck =
  | {
      readonly usable: true;
      readonly version: string;
      readonly tested: boolean;
      readonly offers?: AgentOffers;
    }
  | { readonly usable: false; readonly reason: string; readonly where?: string };

// The models it lists, each with its efforts, and none if it does not say. It can differ from one
// account to the next.
export type AgentOffers = Pick<OfferedAgent, 'version' | 'models'>;

export interface Agent {
  readonly features: AgentFeatures;
  // Whether the agent that is installed here does what Flux needs. It is really started for this,
  // but in an empty folder and as nobody: no sign-in is looked at and nothing is sent. To be
  // asked at fluxd's start and now and then after it, as an agent may update itself. Of `env`
  // only the PATH is used, and what says whether root may run it.
  readonly check: (env: Readonly<Record<string, string>>) => Promise<AgentCheck>;
  // How that version stands to those that this release was tested with. Missing if nobody can say.
  readonly testedWith?: (version: string) => TestedWith;
  // For fluxd's own end: whatever it is being asked outside of a session, or is just starting, is
  // given up at once, and nothing new begins. Sessions are ended by themselves.
  readonly close: () => void;
  // What the agent would sign in with there, found without starting it, sending anything as the
  // person, or running anything a repo brings. Of a repo it reads the settings where the agent
  // starts, and the local ones also at its root and in the main checkout. To be asked before every
  // turn, as all this can change at any time. Rejects with NoSignInAnswerError when the agent does
  // not answer, with AgentUnusableError when it does not do what Flux needs, and with
  // SettingsUnreadableError as `start` does; then nothing may be sent.
  readonly signIn: (place: SignInPlace) => Promise<SignInFound>;
  // How the person signs in to an account in `accountFolder`, by the agent's own command and in a
  // browser on any device. Nothing is started by this. Rejects as `signIn` does, and with
  // SignInChangedError when what an organisation has set would sign in elsewhere. Missing if the agent
  // has no such command, or looks after its sign-ins by itself.
  readonly logIn?: (place: LogInPlace) => Promise<LogInCommand>;
  // Resolves when the agent is ready for a message. Until then it holds back its events. Rejects
  // with NoHistoryError when it has no history to resume, with SessionRunningError when an earlier
  // process of that session is not gone yet, with SettingsUnreadableError when it cannot be told
  // what the person or the repo has set, and with AgentGoneError when the process ends, or has to
  // be ended, before it was ready. With SignInChangedError when something in `agreed` is gone or is
  // another one by now, or is also set in a place that was not agreed to, or when managed settings
  // hold more than was agreed to. After a rejection nothing is left running.
  readonly start: (options: AgentStart) => Promise<AgentSession>;
  // What the agent itself has kept of a session, or undefined when it has nothing. Rejects when it
  // cannot be looked at: nothing may be given again on that. Only true once
  // the process is gone: until then the agent may not have written down what it has read.
  readonly history: (place: HistoryPlace) => Promise<AgentHistory | undefined>;
  // Marks a history as in use, so that the agent's own clean-up of old ones leaves it alone. To
  // be called at fluxd's start and every few hours. Does nothing when there is no history.
  readonly renewHistory: (place: HistoryPlace) => Promise<void>;
}

export interface SignInPlace {
  readonly folder: string;
  readonly accountFolder?: string;
  readonly env: Readonly<Record<string, string>>;
}

export type LogInPlace = SignInPlace & Required<Pick<SignInPlace, 'accountFolder'>>;

// It says an address, waits for the code from there as one line, and ends with 0 once it has signed in.
export interface LogInCommand {
  readonly program: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  // What it says when it waits for the code, and when it waits for it again as it was not a whole one.
  readonly asks: RegExp;
  readonly asksAgain: RegExp;
  // To be called once it has said anything, or is gone: what it was started with is not needed any more.
  readonly started: () => Promise<void>;
  // Once it is gone: signs out whoever it has signed in, by the agent's own command and in the same folder.
  // What it keeps elsewhere, such as in the keychain of a Mac, goes with that. Whether that went well.
  readonly undo: (withinMs: number) => Promise<boolean>;
}

export interface SignInFound {
  // Who would pay if nothing below were held back, for everything found taken together.
  readonly pays: 'subscription' | 'api' | 'cloud' | 'nobody' | 'unknown';
  // The account signed in to in the account folder, whatever else was found. Left out when there
  // is none, or when managed settings hide it.
  readonly account?: {
    readonly pays: 'subscription' | 'api';
    readonly email?: string;
    // Its id and not its name, as the id of the account is made from it.
    readonly organisation?: string;
    // In milliseconds since 1970.
    readonly signedInUntil?: number;
  };
  // The agent says that nobody is signed in, but it would say the same if it could not read the
  // sign-in, and something speaks for that.
  readonly isUnsure?: true;
  // The agent looks after its sign-ins by itself, and Flux knows nothing of them: there is no account to
  // pick, and nothing to ask the person.
  readonly isItsOwn?: true;
  // All that would take the place of that account, or lead its sign-in elsewhere. One question
  // to the person, however many there are.
  readonly others: readonly (PayingSignIn | RoutingSignIn)[];
}

// Where something was found: names and places, never a value.
export interface SettingPlace {
  readonly name: string;
  readonly from: 'environment' | 'person' | 'repo' | 'managed';
  // The settings file, when it is in one.
  readonly file?: string;
}

// Pays in place of the account. `key`: a key, a token, or a command that gives one.
export interface PayingSignIn extends SettingPlace {
  readonly kind: 'key' | 'cloud';
}

// Leads the same sign-in elsewhere, or adds to it. Any number of these can be agreed to beside
// one that pays.
export type RoutingSignIn = SettingPlace &
  // `carriesSignIn`: they decide who pays, so its turns are not those of the account. Judged by
  // the names of the headers, and true when in doubt.
  (
    | { readonly kind: 'headers'; readonly carriesSignIn: boolean }
    // Not known who pays. Mostly a part of another one, such as the project of a cloud, which has
    // to be agreed to together with the switch of that cloud.
    | { readonly kind: 'other' }
    | {
        readonly kind: 'address' | 'proxy';
        // Scheme, host and port. The rest can hold a secret, so of that only this much is told.
        readonly origin: string;
        readonly hasPath: boolean;
        // Of the whole address, made with a key only this box has, so that nobody else can test
        // guesses against it. Another hash is another address, and has to be asked again. Left
        // out for one with a user name, password, query or fragment: it cannot be agreed to.
        readonly hash?: string;
      }
  );

// What the person said yes to. With nothing in it, only the account of the account folder.
export interface AgreedSignIn {
  // At most one can pay.
  readonly pays?: PayingSignIn;
  readonly beside: readonly RoutingSignIn[];
}

export interface HistoryPlace {
  readonly session: string;
  // The folder that holds the agent's sign-in and histories. Left out, the agent's usual one.
  readonly accountFolder?: string;
  // The one the session is started with, as it says where the usual folder is.
  readonly env: Readonly<Record<string, string>>;
}

export interface AgentHistory {
  // The ids of all messages the agent has read. A message only handed over is not in it.
  readonly read: ReadonlySet<string>;
  // Part of it could not be understood. Then an id that is not in `read` is not known to be
  // unread, and its message is not to be given again without the person.
  readonly doubtful: boolean;
}

// A tool that Flux gives the agent, beside its own and those of the person. `input` is a JSON Schema.
export interface AgentTool {
  readonly name: string;
  readonly about: string;
  readonly input: Readonly<Record<string, unknown>>;
}

// `text` is for the agent. `failed`: nothing was done.
export interface ToolAnswer {
  readonly text: string;
  readonly failed: boolean;
}

export interface AgentTools {
  // Those of now: it can be another list later. See `toolsChanged`.
  readonly list: readonly AgentTool[];
  // Only the process that was started with this can reach it, and no permission is asked. Never
  // rejects. What comes is checked by nobody before. `isSubagent`: an agent asks that the agent of the
  // session has started. `id`: of this call, if the agent has one. The same one again is the same call.
  readonly call: (
    name: string,
    input: unknown,
    isSubagent?: boolean,
    id?: string,
  ) => Promise<ToolAnswer>;
}

export interface AgentStart {
  readonly folder: string;
  readonly accountFolder?: string;
  // A uuid that fluxd picks and writes down before the start. Otherwise the history could not be
  // found if fluxd died right after.
  readonly session: string;
  // Go on with that session, which has a history. Left out, it begins now.
  readonly resume?: boolean;
  readonly model: string;
  readonly effort?: string;
  // The context size at which the agent compacts by itself inside a long turn.
  readonly compactAt?: number;
  readonly permission: 'ask' | 'allow-all';
  // Of `SignInFound.others`, what the person said yes to. All else is held back for as long as
  // the process runs, whether it is there now or turns up later.
  readonly agreed: AgreedSignIn;
  // The environment for the process, given as it is: the agent takes out what was not agreed to.
  // Nothing is added from fluxd's own.
  readonly env: Readonly<Record<string, string>>;
  readonly tools?: AgentTools;
  // Asked each time its context was compacted, in the middle of a turn too: what it is to know from
  // there on, in no more than so many characters. An agent that has no way for this never asks.
  readonly afterCompact?: (most: number) => string | undefined;
  // Asked each time a turn is about to end by itself: what the agent is to do before that, in the same
  // turn. Nothing lets it end. Not after a stop or an error. An agent that has no way for this never asks.
  readonly atEnd?: () => string | undefined;
  // Called in order, one event at a time.
  readonly onEvent: (event: AgentEvent) => void;
}

export interface AgentMessage {
  // Flux's own id for it. The same message always has the same id, also after a crash.
  readonly id: string;
  readonly text: string;
  // Within what `features.pictures` says.
  readonly pictures?: readonly ShownPicture[];
}

export interface ShownPicture {
  readonly kind: string;
  readonly bytes: Buffer;
}

// Once the process is gone, `send` and `answer` throw AgentGoneError and the rest rejects with
// it, calls still waiting for an answer included. Only `end` still resolves, and a `stop` that was
// waiting for its turn, as no turn is open any more. What the agent will not do, as with a model it
// does not know, rejects with AgentRefusedError.
export interface AgentSession {
  readonly id: string;
  // Known once it is ready.
  readonly offers: AgentOffers;
  // `repeat`: the agent has read this message or still holds it, and nothing was sent.
  // `given` is no proof that it was never read, after a `doubtful` history.
  // `resume-first`: this process dropped it before, and would now ignore it without a word. Nothing
  // was sent. End the session and start it again, with `resume` if it has a history, and give the
  // message there.
  readonly send: (message: AgentMessage) => 'given' | 'repeat' | 'resume-first';
  // True only when the agent says it dropped the message unread.
  readonly cancel: (messageId: string) => Promise<boolean>;
  // Drops every unread message, then ends the turn. Background work goes on. It can take
  // seconds. Resolves after that turn's `turn-ended`, or after `exited` with `died` if the agent
  // had to be killed for it: then no `turn-ended` comes. The agent may next open a turn of its
  // own, which takes a stop of its own.
  readonly stop: () => Promise<void>;
  readonly answer: (questionId: string, answer: PermissionAnswer) => void;
  // From its next request on, also in the middle of a turn. Only for one that it lists. `too-large`:
  // what the session holds does not fit into that one, and it goes on with the one it had.
  readonly setModel: (model: string) => Promise<'set' | 'too-large'>;
  // `null` is its own.
  readonly setEffort: (effort: string | null) => Promise<void>;
  // Only between turns. `keep` says in words what the summary must hold on to.
  readonly compact: (keep: string) => Promise<CompactResult>;
  readonly contextSize: () => Promise<ContextSize>;
  // What was used since the last `turn-ended` or the last call of this. For a turn about to be cut.
  readonly takeUsage: () => Promise<readonly ModelUsage[]>;
  readonly stopBackground: (workId: string) => Promise<void>;
  // `AgentTools.list` is another one now, and the agent is to have the new ones from its next request
  // on. It may still know, and call, one that is gone. Left out by one that reads it only at its start.
  readonly toolsChanged?: () => Promise<void>;
  // Ends the process and all it started. An open turn gets no `turn-ended`, only `exited`.
  readonly end: () => Promise<void>;
}

export type PermissionAnswer =
  | { readonly allow: true }
  | { readonly allow: false; readonly reason: string };

export type CompactResult =
  | { readonly ok: true; readonly before: number; readonly after: number }
  // `isBusy`: a turn is open, so nothing was begun.
  | { readonly ok: false; readonly reason: string; readonly isBusy?: true };

export interface ContextSize {
  readonly size: number;
  readonly window: number;
  // Left out when the agent will not compact by itself.
  readonly compactsAt?: number;
  // The largest size at which it can be told to, as the window of its model leaves no room for more.
  // Left out as long as that is not known.
  readonly compactsAtMost?: number;
}

// A count the agent does not give is left out, never 0.
export interface ModelUsage {
  readonly model: string;
  readonly input?: number;
  readonly cacheRead?: number;
  readonly cacheWrite5m?: number;
  readonly cacheWrite1h?: number;
  readonly output?: number;
  readonly webSearches?: number;
  // The agent's own cost, in US dollars, and whether it had to guess the price.
  readonly cost?: number;
  readonly costIsGuess?: boolean;
}

export interface BackgroundWork {
  readonly id: string;
  readonly description: string;
  // Left out when the agent does not say.
  readonly sort?: 'agent' | 'command';
}

// Of what one stretch of time allows.
export interface PartUsed {
  // From 0 to 100.
  readonly percent: number;
  // In milliseconds since 1970: when it begins anew.
  readonly resets: number;
}

export interface AccountUsed {
  readonly fiveHour?: PartUsed;
  readonly weekly?: PartUsed;
}

export type AgentEvent =
  // `agent`: it opened the turn by itself, as when background work ended.
  // Such a turn can end with nothing said or used, as after a resume that cut background work.
  | { readonly kind: 'turn-opened'; readonly by: 'message' | 'agent' }
  | TurnEnded
  // `read` is not proof after a crash: the agent says it before the message is in its history.
  // Once `exited` has come, only `history` decides what was read.
  // `read` comes after the `turn-opened` of the turn it was read in.
  | {
      readonly kind: 'message';
      readonly id: string;
      readonly state: 'waiting' | 'read' | 'dropped';
    }
  // What it is about to use.
  | { readonly kind: 'model'; readonly model: string }
  // The model that gave the answers from here on in this turn, by its full name.
  | { readonly kind: 'answering'; readonly model: string }
  // How much of its account is used, for as much of it as the agent says. Said whenever that has changed,
  // also between two turns.
  | ({ readonly kind: 'account-used' } & AccountUsed)
  // Live text. The finished piece follows as `text` and is the one to keep.
  | { readonly kind: 'text-part'; readonly text: string }
  // `within` is the id of the tool call whose subagent this belongs to.
  | { readonly kind: 'text'; readonly text: string; readonly within?: string }
  | {
      readonly kind: 'tool-started';
      readonly id: string;
      readonly tool: string;
      readonly input: unknown;
      readonly within?: string;
    }
  | {
      readonly kind: 'tool-ended';
      readonly id: string;
      readonly output: string;
      readonly failed: boolean;
      readonly within?: string;
    }
  | {
      readonly kind: 'permission-asked';
      readonly id: string;
      readonly tool: string;
      readonly input: unknown;
    }
  // Always the full list.
  | { readonly kind: 'background'; readonly work: readonly BackgroundWork[] }
  // It put something new where others see it, such as a pull request, or opened a closed one `again`.
  // The address is what the agent says.
  | { readonly kind: 'published'; readonly address: string; readonly again?: boolean }
  | { readonly kind: 'compacted'; readonly before: number; readonly after: number }
  // The last event. `ended`: fluxd asked for it. `died`: anything else.
  | { readonly kind: 'exited'; readonly how: 'ended' | 'died'; readonly reason: string };

export type TurnEnded = {
  readonly kind: 'turn-ended';
  // The messages read in this turn. Empty for a turn of the agent's own, unless one was read
  // while it ran.
  readonly answered: readonly string[];
  readonly usage: readonly ModelUsage[];
  // How many files the agent's own tools changed, and whether any answer came in fast mode. Left
  // out when the agent does not say.
  readonly files?: number;
  readonly fast?: boolean;
  // The program answered an order by itself, such as `/cost`, and asked no model for an answer.
  readonly isOwnOrder?: true;
} & TurnEnd;

// `reason` is the agent's own text, to be shown. Only `why` may decide anything.
export type TurnEnd =
  | { readonly how: 'finished' | 'stopped' }
  | {
      // The account can do no more.
      readonly how: 'out';
      readonly why: 'limit' | 'signed-out' | 'billing';
      readonly reason: string;
      // In milliseconds since 1970, if the agent knows it.
      readonly resetsAt?: number;
    }
  // Overloaded, broken or out of reach. Nothing is wrong with the account.
  | { readonly how: 'out'; readonly why: 'service'; readonly reason: string }
  // `other-sign-in`: the agent was about to use another one than agreed. Something may have been
  // sent with it already. Of a compaction this is told as well, whatever `compact` gives.
  // `other`: none of these.
  | {
      readonly how: 'failed';
      readonly why: 'other-sign-in' | 'other';
      readonly reason: string;
    };
