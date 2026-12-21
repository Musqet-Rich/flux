import type { SessionSummary } from '@flux/protocol';

import { managerTools } from '../manager-tools.ts';
import { chainGate } from '../chain-gate.ts';
import { prTools } from '../pr-tools.ts';
import { tierTools } from '../tier-tools.ts';
import { tiers } from '../tree/tiers.ts';
import { treeIndex } from '../tree/tree-index.ts';

// The role card (ADR 0063 § 10.2): a short block in every session's system prompt, appended at each
// spawn (appended-prompt.ts) and in the note to a session adopted into the tree (tell-adopted.ts).
// It names the session's role, the tools it has, its report rule and, for a Lead, the reuse rule
// (§ 13), then points at the manual for the rest. The tool list is built from the same two flags
// the spawn gives the MCP servers (create-mcp-config.ts): `managed` (a live parent, so
// flux_report; else flux_choices and flux_push) and `manager` (the manager tools). So the card
// names exactly the tools the session sees, whatever its place.

type Role = 'director' | 'lead' | 'deep' | 'builder' | 'top' | 'manager';

const names = (tools: readonly { name: string }[]): string[] => tools.map((tool) => tool.name);

// The tools a session with these flags is served: the manager server's, then the floor's.
const toolsOf = (managed: boolean, manager: boolean): string[] => [
  ...(manager ? names(managerTools.tools) : []),
  ...prTools.names,
  ...names(tierTools.listed(managed)),
];

const who: Record<Role, string> = {
  director: 'Director, the one session at the top of the tree. You open Leads only',
  lead: 'Lead, a manager one tier below the top. You open Builders only',
  deep: 'a manager below a Lead, kept from before 2.0. You open nothing',
  builder: 'Builder, the tier that does the work. You open nothing',
  top: 'a top-level session: the operator manages you directly. You open nothing',
  manager: 'a manager outside the tiers. You open plain sessions, never a manager',
};

const caps: Partial<Record<Role, string>> = {
  director: ', at most 8 live; each Lead runs its own Builders.',
  lead: ', at most 8 live.',
};

const reportManaged =
  'End every turn with one flux_report: kind done, blocked, question or progress; needs none, ' +
  'manager or operator. Only done, blocked, question or a needs other than none wakes your ' +
  'manager; its text is never read for that.';

const reportTop =
  'You have no report tool: your reply is your status to the operator, and flux_push rings ' +
  'their phone when they are needed now.';

// § 13, and the broadcast rule (§ 5.5) a Lead is the one to receive.
const reuse =
  'Reuse a Builder first; open one only for parallel work. A plain flux_send keeps its context ' +
  'and revives one that exited or an archived one of yours (counted against your 8 again). ' +
  'fresh: true clears it first, keeping its worktree, and is refused while it is busy, has ' +
  'uncommitted changes or has a PR it published still open. A message labelled "Broadcast ' +
  'from …" is for you: act on it, do not relay it.';

// With the chain gate closed a Director or Lead opens plain sessions (tree/place-session.ts), as a
// plain manager does, so it gets that card.
// A manager deeper than a Lead (placed before 2.0, ADR 0063 § 1) is a Lead by its flags, but its
// depth lets it open nothing (tree/tiers.ts), so it gets a card of its own.
const roleOf = (
  self: SessionSummary,
  managed: boolean,
  chainOpen: boolean,
  depth: number,
): Role => {
  const tier = tiers.roleOf(self);
  if (tier === 'builder' && managed) return 'builder';
  if (chainOpen && tier === 'lead' && depth > 1) return 'deep';
  if (chainOpen && (tier === 'director' || tier === 'lead')) return tier;
  return self.manager === true ? 'manager' : 'top';
};

// The card for `session`, or undefined when the store does not have it. `manual` is the path of
// the manual the daemon wrote (help/manual-file.ts); omitted, the card has no manual line.
// `chainOpen` is the chain gate (chain-gate.ts), open unless the daemon's config closes it.
export const roleCard = (
  sessions: { list: () => SessionSummary[] },
  session: string,
  manual?: string,
  chainOpen: boolean = chainGate.on,
): string | undefined => {
  const tree = treeIndex(sessions);
  const self = tree.get(session);
  if (self === undefined) return undefined;
  const parent = self.parent === undefined ? undefined : tree.get(self.parent);
  const managed = parent !== undefined && parent.archived !== true;
  const role = roleOf(self, managed, chainOpen, tree.depth(session));
  const lines = [
    `Your role: ${who[role]}${caps[role] ?? '.'}`,
    `Your tools: ${toolsOf(managed, self.manager === true).join(', ')}.`,
    managed ? reportManaged : reportTop,
    ...(role === 'lead' ? [reuse] : []),
    ...(manual === undefined ? [] : [`The Flux manual has the detail: ${manual}`]),
  ];
  return lines.join('\n');
};
