import type { SessionSummary } from '@flux/protocol';

import { treeIndex } from '../tree/tree-index.ts';

// The lines a session in the manager tree gets appended to its system prompt at each spawn (ADR
// 0042 §§ 1, 3, 6, 8, 18, 22), after the role card (role-card.ts, ADR 0063 § 10.2, which carries
// the report rule and the broadcast rule) and before its Agent's role. A routed child (one whose
// parent is a live session) learns its depth and its manager's id; a Builder also
// learns to end its turn on CI or a review, its PR subscription waking it (§ 22, ADR 0063
// § 7). A `chain` manager learns how wakes work and the § 18 role lines for its
// tier. A session outside the tree gets nothing, so with the chain gate off every prompt is what it
// was.

// § 22: a Builder that ends its turn with nothing running while it waits is reported idle. Its PR
// subscription (ADR 0063 § 7) is its watch: it ends the turn, and the daemon wakes it when the PR
// moves. Its idle meanwhile is digest, but a turn ending with no report still wakes its manager.
const watch =
  "If you're waiting on CI, a review or a merge, report it as progress with needs none " +
  '(status: waiting on PR #<n>) and end your turn: a PR you opened, or read with flux_pr, ' +
  'subscribes you, and a review, finished checks, a conflict or a merge on it wakes you. Use ' +
  'flux_pr for a one-off read, never poll gh. ' +
  'Your report decides whether your manager is woken, and a turn that ends with no report ' +
  'always wakes it.';

// ADR 0061 § 5: a manager with no live manager above it (the Director, an orphaned Lead)
// decides when the phone rings, so what needs the operator from it rings, not only a showstopper.
const ring =
  "You decide when the operator's phone rings, for yourself and the sessions under you. Unlike " +
  'other sessions, call flux_push whenever you are blocked or need the operator to decide, not ' +
  'only for a showstopper.';

const wakes = [
  'How wakes work: reports from the sessions under you arrive as messages from the daemon, not ' +
    'from the operator. Each starts `[flux wake] <n> entries; context <k> tokens`, then one line ' +
    'per entry, `[flux] <entry id> <session> "<title>" <kind>: <text>`, with the turn\'s final ' +
    'reply as an indented block under it.',
  'A done, a blocked, a question, any needs other than none, a crash, a restart and a stop ' +
    'without a report wake you. Progress with needs none is digest: it rides along with the ' +
    'next wake, or wakes you once the oldest such entry is 60 minutes old. Wakes are at least 2 ' +
    'minutes apart, and anything else pending rides along with the next one. A report that ' +
    'needs the operator is for you to carry up.',
  "Answer a child's question with flux_send. Delivery can repeat: record the entry ids " +
    'you have acted on and skip any you have seen. Once you have acted on a wake, end the turn.',
].join('\n');

// The Director's addition to the wakes block (§ 6): how its Leads' progress reaches it.
const directorWakes =
  "A Lead's progress with needs none is digest: it flushes when your whole subtree goes " +
  'quiet, or after 60 minutes.';

const discipline = [
  'Keep the state of the work in a notes file, with the entry ids delivered to you.',
  'End each wake turn as read, act, log and stop.',
  'Use flux_read with no target first, for every last report; read a target only when its report is not enough.',
  'Close finished Builders: each manager has room for 8 sessions under it.',
].join('\n');

const director =
  'You are the Director, the root of the tree: your reply is your status to the operator, ' +
  'on wakes and unattended work as on their own messages, and flux_push rings their phone when ' +
  'something needs them now.';

const leadWork = [
  'Send done only when a phase is complete, not after each dispatch.',
  "Relay the operator's answer to a Builder's question promptly.",
];
const handWaits =
  'Hand external waits (CI, review bots) to a Builder, which waits on a small context of its ' +
  'own, rather than ending your turn with nothing running.';

// A Lead is told where it sits: under a live Director, or with none above it (its Director
// archived), when it answers to the operator. A manager deeper than a Lead (placed before 2.0,
// ADR 0063 § 1) keeps the sessions under it but opens nothing (tree/tiers.ts).
const lead = (parent: SessionSummary | undefined, depth: number): string => {
  if (depth > 1) {
    return [
      'You are a manager below a Lead, placed there before Flux 2.0: you open nothing, and ' +
        'manage only the sessions already under you.',
      ...leadWork,
    ].join('\n');
  }
  const where =
    parent === undefined
      ? 'You are a Lead with no live Director above you, so you answer to the operator directly.'
      : 'You are a Lead under the Director.';
  return [where, handWaits, ...leadWork].join('\n');
};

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
  const level = tree.depth(session);
  const depth = `You are at depth ${String(level)} of the Flux session tree (the Director is 0).`;
  const reports = parent === undefined ? [] : [`You report to manager session ${parent.session}.`];
  const isDirector = self.parent === undefined;
  const role = isDirector ? director : lead(parent, level);
  const block = isDirector ? `${wakes}\n${directorWakes}` : wakes;
  const top = parent === undefined ? [ring] : [];
  const lines = manager ? [...top, block, discipline, role] : [watch];
  return [depth, ...reports, ...lines].join('\n\n');
};
