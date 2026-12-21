import type { SessionRole } from '@flux/protocol';

import { DaemonError } from '../daemon-error.ts';
import type { TreeIndex } from './tree-index.ts';

// The fixed tiers by depth (ADR 0063 § 1, amending ADR 0042 § 1). The Director is the one
// parentless `chain` manager, depth 0, and opens Leads only; a Lead is a `chain` manager at depth
// 1 and opens Builders only; a Builder is no manager and opens nothing. A plain 0025 manager is
// outside the tiers (`role` undefined). The role a session takes follows its parent's depth, so
// an open names no role: `childRole` is what the daemon gives it. A Builder placed straight under
// the Director by v1.8.0 keeps running as a Builder; no new placement of that shape passes `rule`.

const leadDepth = 1;
const builderDepth = 2;
// Live Leads under the Director, and live Builders under each Lead (§ 1.3). Under the Director
// only Leads count, so a v1.8.0 Builder there never holds a Lead's place.
const cap = 8;

interface Flags {
  parent?: string;
  manager?: boolean;
  chain?: boolean;
}

const roleOf = (s: Flags): SessionRole | undefined => {
  if (s.chain === true) return s.parent === undefined ? 'director' : 'lead';
  return s.manager === true ? undefined : 'builder';
};

// `SessionSummary.tier`, only for a session in the tree (`chain`, or with a parent): absent for a
// plain manager, and for an Unassigned or flat session, so with the chain gate off, when nothing
// is in the tree, every summary is as it was before.
const field = (s: Flags): { tier?: SessionRole } => {
  if (s.chain !== true && s.parent === undefined) return {};
  const role = roleOf(s);
  return role === undefined ? {} : { tier: role };
};

// The role of a session placed under `parent`; refused under a parent too deep to open anything.
const childRole = (tree: TreeIndex, parent: string): SessionRole => {
  const depth = tree.depth(parent) + 1;
  if (depth === leadDepth) return 'lead';
  if (depth === builderDepth) return 'builder';
  throw new DaemonError('bad_params', `session ${parent} is a Builder: a Builder opens nothing`);
};

const refuse = (parent: string, opens: string, what: string): never => {
  throw new DaemonError('bad_params', `${parent} opens ${opens} only, and this session is ${what}`);
};

// A placement under `parent` must take the role its depth gives (`childRole`), and the parent must
// have room for one more of that role, `session` (on a re-parent) never counted against itself.
const rule = (tree: TreeIndex, parent: string, placed: Flags & { session?: string }): void => {
  const role = childRole(tree, parent);
  const actual = roleOf({ ...placed, parent });
  if (role === 'lead' && actual !== 'lead') {
    refuse(`the Director ${parent}`, 'Leads', 'not a Lead');
  }
  if (role === 'builder' && actual !== 'builder') {
    refuse(`the Lead ${parent}`, 'Builders', 'a manager');
  }
  refuseFull(tree, parent, placed);
};

// The cap alone (§ 1.3): `parent` must have room for one more of the role its depth gives,
// `session` never counted against itself. A revive (ADR 0063 § 13.3) is refused here at the cap
// rather than sent to Unassigned as the operator's unarchive is (rejoin-tree.ts).
const refuseFull = (tree: TreeIndex, parent: string, placed: { session?: string }): void => {
  const role = childRole(tree, parent);
  const taken = tree
    .liveChildren(parent)
    .filter((s) => s.session !== placed.session && roleOf(s) === role);
  if (taken.length < cap) return;
  const what =
    role === 'lead' ? 'Leads: archive one' : 'Builders: archive one, or use another Lead';
  throw new DaemonError('conflict', `session ${parent} already has ${String(cap)} live ${what}`);
};

// `rule` as a yes or no, for a move that falls back to Unassigned rather than failing.
const fits = (tree: TreeIndex, parent: string, placed: Flags & { session: string }): boolean => {
  try {
    rule(tree, parent, placed);
    return true;
  } catch (error) {
    if (error instanceof DaemonError) return false;
    throw error;
  }
};

export const tiers: {
  cap: number;
  roleOf: typeof roleOf;
  field: typeof field;
  childRole: typeof childRole;
  rule: typeof rule;
  refuseFull: typeof refuseFull;
  fits: typeof fits;
} = { cap, roleOf, field, childRole, rule, refuseFull, fits };
