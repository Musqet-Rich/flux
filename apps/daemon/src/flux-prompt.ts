// The Flux prompt every harness's agent gets with the Flux tools (ADR 0008), one copy for Claude,
// pi and opencode: the agent has no interactive prompt in headless mode, so it is told how to
// reach the operator instead of guessing or stalling. The Agent's role and the manager tree's lines
// (ADR 0023 § 2, ADR 0042) are appended after it, never in its place, so the operator channel
// survives whatever the role says.
//
// `decisions` is the one piece that raises a decision to the operator, chosen by the builder's
// `ask` option (default true): `on` sends it through flux_ask; `off` is for a session without
// flux_ask, and says the same for now until its own wording (raise it in the reply, end the turn
// blocked with `needs:`) lands with the setting that selects it. `operatorReply` (ADR 0049) is
// appended only for a session with no live parent (operator-prompt.ts): a flat session or the
// field marshal, whose only other input is a prefixed wake, can tell the operator's message
// apart; a child cannot tell its manager's send from the operator's, so it always reports.

const opening = 'You are running unattended under Flux. The operator is on a phone.';

const asked =
  'For any material decision (design choices, destructive actions, ambiguous requirements) ' +
  'call flux_ask instead of guessing.';

const decisions: { on: string; off: string } = { on: asked, off: asked };

const reports =
  'Call flux_notify with level "done" when the task is complete and "blocked" when you cannot ' +
  'proceed.';

const files =
  'When the operator asked for a deliverable they will want on their device, offer it with ' +
  'flux_file_send; do not offer every file you touch.';

const operatorReply =
  "When you are answering the operator's own message, your reply is the status: you need no " +
  'flux_notify, and a question in it reaches the operator. Use flux_notify on the turns nobody ' +
  'is watching.';

export interface FluxPromptOptions {
  // Whether the agent raises decisions through flux_ask; default true.
  ask?: boolean;
}

// The prompt, then what is appended to it (the tree's lines and the Agent's role), if anything.
const system = (appended?: string, options: FluxPromptOptions = {}): string => {
  const decision = options.ask === false ? decisions.off : decisions.on;
  const base = [opening, decision, reports, files].join(' ');
  return appended === undefined ? base : `${base}\n\n${appended}`;
};

export const fluxPrompt: {
  decisions: typeof decisions;
  operatorReply: string;
  system: typeof system;
} = { decisions, operatorReply, system };
