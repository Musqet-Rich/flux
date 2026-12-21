// The Flux prompt every harness's agent gets with the Flux tools (ADR 0008), one copy for Claude,
// pi and opencode: the agent has no interactive prompt in headless mode, so it is told how to
// reach the operator instead of guessing or stalling. The Agent's role and the manager tree's lines
// (ADR 0023 § 2, ADR 0042) are appended after it, never in its place, so the operator channel
// survives whatever the role says.
//
// Its lines follow the session's place in the tree (ADR 0063 §§ 3, 4), decided at each spawn as
// the tool list is, so the two always agree. A managed session (one with a manager) raises a
// decision, and says it is done or blocked, through flux_report, the one upward call. A top-level
// session talks to the operator in its reply: a decision is asked there and the turn ends, and
// flux_push rings the phone for what cannot wait. `operatorReply` is appended only for a session
// with no live parent (operator-prompt.ts), the same sessions as `managed` false: its reply is
// its status on every turn, whoever is watching.

const opening = 'You are running unattended under Flux. The operator is on a phone.';

// A top-level session asks in its reply and ends the turn; the operator answers in the chat.
const decision =
  'For any material decision (design choices, destructive actions, ambiguous requirements), ' +
  'do not guess: ask in your reply with the problem, your recommendation and the options, then ' +
  'end your turn. The operator answers in the chat.';

// A managed session (one with a manager, ADR 0063 § 4) has flux_report: its question, done and
// blocked are report kinds.
const decisionManaged =
  'For any material decision (design choices, destructive actions, ambiguous requirements), ' +
  'do not guess: raise it in your reply with the problem, your recommendation and the options, ' +
  'then end the turn with flux_report kind "question" and needs "manager" (or "operator" when ' +
  "the operator must decide), even when you are answering the operator's own message.";

const reportsManaged =
  'Call flux_report with kind "done" when the task is complete and kind "blocked" when you ' +
  'cannot proceed.';

// ADR 0063 § 3.4: a top-level session's push is an emergency, paced and held as ADR 0060 and 0061
// say (operator-call.ts).
const pushes =
  'Call flux_push only when you need the operator now and cannot go on without them: it rings ' +
  'their phone, at most once in 5 minutes, and quiet hours hold it. Put the detail in your reply ' +
  'as well.';

// The shared folder (ADR 0063 § 9), named by its path at each spawn (appended-prompt.ts), so a
// changed setting reaches the next spawn.
const files = (folder: string): string =>
  'When the operator asked for a deliverable they will want on their device, write it into the ' +
  `shared folder ${folder}; the operator sees every file there. Do not copy every file you touch.`;

const operatorReply =
  'Your reply is your status, whether or not the operator is watching: say in it when the task ' +
  'is complete or you cannot proceed. No tool call is needed to end a turn.';

export interface FluxPromptOptions {
  // Whether the session has a manager, so flux_report (ADR 0063 § 4); default false.
  managed?: boolean;
}

// The prompt, then what is appended to it (the tree's lines and the Agent's role), if anything.
const system = (appended?: string, options: FluxPromptOptions = {}): string => {
  const lines = options.managed === true ? [decisionManaged, reportsManaged] : [decision, pushes];
  const base = [opening, ...lines].join(' ');
  return appended === undefined ? base : `${base}\n\n${appended}`;
};

export const fluxPrompt: {
  files: typeof files;
  operatorReply: string;
  system: typeof system;
} = { files, operatorReply, system };
