import type { SessionState } from '@flux/protocol';
import { guards } from '@flux/protocol';

// What the list (ADR 0046 § 4; `flux_read` with no target, which sends no filter) is asked for, as the control socket carries it: a
// scope and the filters within it. The scope is the caller's children, the sessions whose opener
// or parent is the caller (the default, named by `children: true`), or the whole fleet
// (`all: true`); asking for both is contradictory and refused. The filters only narrow: `repo` (a repository name or path, resolved as the open
// resolves it) and `state` (a non-empty list, where `archived` matches an archived session
// whatever its stored state, and nothing else does). `children` and `all` are only ever `true`.

export type ListedState = SessionState | 'archived';

export interface FleetFilter {
  repo?: string;
  state?: ListedState[];
  children?: true;
  all?: true;
}

const { isFilledString, isArrayOf, isOneOf, isOptional } = guards;

const states = ['idle', 'running', 'waiting_user', 'ended', 'archived'] as const;

const isState = (v: unknown): v is ListedState => isOneOf(v, states);

const isStates = (v: unknown): v is ListedState[] => isArrayOf(v, isState) && v.length > 0;

const isTrue = (v: unknown): v is true => v === true;

// The control-socket guard for `sessions.list` (create-control-socket.ts).
const isList = (v: Record<string, unknown>): boolean =>
  isFilledString(v['session']) &&
  isOptional(v['repo'], isFilledString) &&
  isOptional(v['state'], isStates) &&
  isOptional(v['children'], isTrue) &&
  isOptional(v['all'], isTrue) &&
  !(v['children'] === true && v['all'] === true);

// One value export per file (engineering.md § Code style).
export const fleetFilter: {
  states: typeof states;
  isList: typeof isList;
} = { states, isList };
