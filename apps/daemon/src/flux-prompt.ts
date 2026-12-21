// The Flux prompt every harness's agent gets with the Flux tools (ADR 0008), one copy for Claude,
// pi and opencode: the agent has no interactive prompt in headless mode, so it is told how to
// reach the operator instead of guessing or stalling. The Agent's role and the manager tree's lines
// (ADR 0023 § 2, ADR 0042) are appended after it, never in its place, so the operator channel
// survives whatever the role says.
//
// `decisions` is the one piece that raises a decision to the operator, chosen by the builder's
// `ask` option (default true): `on` sends it through flux_ask; `off` is for a session spawned
// without flux_ask (the operator's ask-tool switch, ADR 0050, or a `chain` manager, ADR 0042 § 3),
// and has it raised in the reply, the turn ended blocked with the question in `needs:`, naming
// the report format since the field marshal has no format line. It says the blocked notify holds
// even on the operator's own turn, where `operatorReply` otherwise needs none (ADR 0049 § 4:
// `blocked` stays the path for real decisions on any turn). The
// spawn passes the same decision that gates the tool, so the prompt always agrees with the tool
// list. `operatorReply` (ADR 0049) is
// appended only for a session with no live parent (operator-prompt.ts): a flat session or the
// field marshal, whose only other input is a prefixed wake, can tell the operator's message
// apart; a child cannot tell its manager's send from the operator's, so it always reports.

const opening = 'You are running unattended under Flux. The operator is on a phone.';

const asked =
  'For any material decision (design choices, destructive actions, ambiguous requirements) ' +
  'call flux_ask instead of guessing.';

const raised =
  'For any material decision (design choices, destructive actions, ambiguous requirements), ' +
  'do not guess: raise it in your reply with the problem, your recommendation and the options, ' +
  'then end the turn with flux_notify level "blocked" and the question in needs: (status / needs / ' +
  "next), even when you are answering the operator's own message.";

// A managed session (one with a manager, ADR 0063 § 4) has flux_report, the one upward call: its
// question, done and blocked are report kinds, so its lines name no flux_notify.
const raisedManaged =
  'For any material decision (design choices, destructive actions, ambiguous requirements), ' +
  'do not guess: raise it in your reply with the problem, your recommendation and the options, ' +
  'then end the turn with flux_report kind "question" and needs "manager" (or "operator" when ' +
  "the operator must decide), even when you are answering the operator's own message.";

const decisions: { on: string; off: string; offManaged: string } = {
  on: asked,
  off: raised,
  offManaged: raisedManaged,
};

const reports =
  'Call flux_notify with level "done" when the task is complete and "blocked" when you cannot ' +
  'proceed.';

const reportsManaged =
  'Call flux_report with kind "done" when the task is complete and kind "blocked" when you ' +
  'cannot proceed.';

// ADR 0061 § 5: the agent, not the box, decides when the phone rings. While a manager above a
// child is live, the child's push: true is dropped and only an urgent blocked notify rings
// (create-control-handler.ts); with none live, its push is sent (routing/phone-rule.ts). An agent
// cannot tell which holds, so the line states the condition, not the agent's place in the tree.
const pushes =
  'A blocked report goes to the feed only. When it is a showstopper and nobody has responded, ' +
  "notify again with push: true to ring the operator's phone. Keep urgent: true for what cannot " +
  'wait for quiet hours to end, such as a production outage. While a manager above you is ' +
  'running, it decides: your push: true is not sent and only an urgent blocked notify rings. ' +
  'Otherwise, you decide.';

// The shared folder (ADR 0063 § 9), named by its path at each spawn (appended-prompt.ts), so a
// changed setting reaches the next spawn.
const files = (folder: string): string =>
  'When the operator asked for a deliverable they will want on their device, write it into the ' +
  `shared folder ${folder}; the operator sees every file there. Do not copy every file you touch.`;

const operatorReply =
  "When you are answering the operator's own message, your reply is the status: you need no " +
  'flux_notify, and a question in it reaches the operator. Use flux_notify on the turns nobody ' +
  'is watching.';

export interface FluxPromptOptions {
  // Whether the agent raises decisions through flux_ask; default true.
  ask?: boolean;
  // Whether the session has a manager, so flux_report (ADR 0063 § 4); default false.
  managed?: boolean;
}

// The prompt, then what is appended to it (the tree's lines and the Agent's role), if anything.
const system = (appended?: string, options: FluxPromptOptions = {}): string => {
  const managed = options.managed === true;
  const off = managed ? decisions.offManaged : decisions.off;
  const decision = options.ask === false ? off : decisions.on;
  const base = [opening, decision, managed ? reportsManaged : reports, pushes].join(' ');
  return appended === undefined ? base : `${base}\n\n${appended}`;
};

export const fluxPrompt: {
  decisions: typeof decisions;
  files: typeof files;
  operatorReply: string;
  pushes: string;
  system: typeof system;
} = { decisions, files, operatorReply, pushes, system };
