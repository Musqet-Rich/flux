import type { SessionSummary } from '@flux/protocol';

import { treeIndex } from '../tree/tree-index.ts';

// The lines a session in the manager tree gets appended to its system prompt at each spawn (ADR
// 0042 §§ 1, 3, 6, 8, 18, 22), after the Flux prompt and before its Agent's role. A routed child
// (one whose parent is a live session) learns its depth and the report format; a captain also
// learns to wait on CI or a review with a background flux_pr_wait rather than sit idle (§ 22,
// ADR 0058). A `chain` manager learns that it has no `flux_ask`, how wakes work and the § 18 role
// lines for its rank. A session outside the tree gets nothing, so with the chain gate off every
// prompt is what it was.

const report =
  'Report through flux_notify on every turn, replies to the operator included, with the ' +
  'summary written as `status: <what you did> / needs: ' +
  '<what you need, or exactly none> / next: <what you do next>`. The daemon reads `needs:` from ' +
  'that summary only: write exactly `needs: none` when you need nothing; anything else wakes ' +
  'your manager, and so does a report it cannot parse. Use level done when your task is ' +
  'complete, blocked when you cannot go on, info for progress. The notify is extra: your reply ' +
  'still carries the same status.';

// § 22: a captain that ends its turn with nothing running while it waits is reported idle. The PR
// tools (ADR 0045) are its watch: a background flux_pr_wait (ADR 0058) lets it end the turn, and
// the daemon's message wakes it when the PR moves, its quiet turns meanwhile waking no manager.
const watch =
  "If you're waiting on CI, a review or a merge, call flux_pr_wait with background: true " +
  '(until checks, review, clean or merged; timeoutMinutes up to 1440 for a slow review), report ' +
  'it as info with `needs: none` (status: waiting on PR #<n>), and end your turn: the daemon ' +
  'messages you when the wait ends. Use flux_pr for a one-off read, never poll gh; it also ' +
  'subscribes you, so a review, finished checks, a conflict or a merge on a PR you opened or ' +
  'read wakes you. ' +
  "Don't end your turn with nothing running or pending, or you'll be reported idle.";

// The Flux prompt above already gives a chain manager the off decision line (flux-prompt.ts:
// raise it in the reply, end blocked with needs:), so this keeps only what is a manager's own.
const noAsk =
  'You have no flux_ask: a manager waiting on an answer would stop its whole subtree. A ' +
  'question you raise as above is answered by an ordinary message from your parent or the ' +
  'operator.';

// ADR 0061 § 5, as the operator confirmed it: a manager with no live manager above it (the field
// marshal, an orphaned general) decides when the phone rings, so what needs the operator from it
// always asks to push. The line is chosen at spawn and a prompt is never rewritten: a general
// spawned under a live manager does not get it, and keeps only the Flux prompt's push line even
// if every manager above it later goes down and it decides for itself.
const ring =
  "You decide when the operator's phone rings, for yourself and the sessions under you. Unlike " +
  'other sessions, send every blocked notify, and any notify whose `needs:` is not exactly ' +
  '`none`, with push: true, not only a showstopper.';

const wakes = [
  'How wakes work: reports from the sessions under you arrive as messages from the daemon, not ' +
    'from the operator. Each starts `[flux wake] <n> entries; context <k> tokens`, then one line ' +
    'per entry, `[flux] <entry id> <session> "<title>" <kind>: <text>`, with the turn\'s final ' +
    'reply as an indented block under it.',
  'A blocked, a question, any `needs:` other than exactly `none`, a crash, a restart, a stop ' +
    'without a report, a done from a `report: "each"` send, and a captain from an `each` send ' +
    'going idle with nothing queued wake you. Progress (info with `needs: none`) is digest: it ' +
    'rides along with the next wake, or waits with its batch. A done with `needs: none` from a ' +
    '`report: "batch"` send (and a batch captain going idle) waits in a digest until none of that ' +
    'batch is still running or holding an open ask, or until the oldest such entry is 60 minutes ' +
    'old; a question a child already raised is not raised again. Wakes are at least 2 minutes ' +
    'apart, and ' +
    'anything else pending rides along with the next one.',
  "Answer a child's flux_ask with flux_session_answer. Delivery can repeat: record the entry ids " +
    'you have acted on and skip any you have seen. Once you have acted on a wake, end the turn.',
].join('\n');

// The field marshal's addition to the wakes block (§ 6): how its generals' progress reaches it.
const marshalWakes =
  "A general's progress done with `needs: none` is digest: it never ages out, and flushes when " +
  "your whole subtree goes quiet. A manager's done with its whole subtree quiet always wakes " +
  'its parent, whatever `needs:` says.';

const discipline = [
  'Keep the campaign state in a notes file, with the entry ids delivered to you.',
  'End each wake turn as read, act, log and stop.',
  'Use flux_read with no target first, for every last report; read a target only when its report is not enough.',
  'Close finished captains: each manager has room for 8 sessions under it.',
  'Send parallel work, and work queues, with report: "batch".',
].join('\n');

const marshal =
  'You are the field marshal, the root of the chain: on wakes and unattended work, where nobody ' +
  "is watching, reach the operator through flux_notify; when you answer the operator's own " +
  'message, your reply is the status.';

const general = [
  'You are a general under the field marshal.',
  'Hand external waits (CI, review bots) to a captain, which waits on a small context of its ' +
    'own, rather than ending your turn with nothing running.',
  'Send done only when a phase is complete, not after each dispatch.',
  "Relay the operator's answer to a captain's question promptly.",
].join('\n');

// Its parent, unless archived: the manager its reports go to. A `down` parent still counts, since
// its children stay routed and § 10's escalation covers it.
const liveParent = (
  tree: ReturnType<typeof treeIndex>,
  s: SessionSummary,
): SessionSummary | undefined => {
  const parent = s.parent === undefined ? undefined : tree.get(s.parent);
  return parent?.archived === true ? undefined : parent;
};

// The appended lines for `session`, or undefined when it is outside the tree.
export const chainPrompt = (
  sessions: { list: () => SessionSummary[] },
  session: string,
): string | undefined => {
  const tree = treeIndex(sessions);
  const self = tree.get(session);
  if (self === undefined) return undefined;
  const parent = liveParent(tree, self);
  const manager = self.chain === true;
  if (parent === undefined && !manager) return undefined;
  const depth = `You are at depth ${String(tree.depth(session))} of the Flux command chain (the field marshal is 0).`;
  const reports =
    parent === undefined ? [] : [`You report to manager session ${parent.session}. ${report}`];
  const isMarshal = self.parent === undefined;
  const rank = isMarshal ? marshal : general;
  const block = isMarshal ? `${wakes}\n${marshalWakes}` : wakes;
  const top = parent === undefined ? [ring] : [];
  const lines = manager ? [noAsk, ...top, block, discipline, rank] : [watch];
  return [depth, ...reports, ...lines].join('\n\n');
};
