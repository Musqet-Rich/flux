import type { SessionState } from '@flux/protocol';
import { guards } from '@flux/protocol';

// The filters of `flux_sessions_list` (ADR 0046 § 4) as the control socket carries them: `repo`
// (a repository name or path, resolved as the open resolves it), `state` (a non-empty list),
// `children` (only the sessions the caller opened) and `all` (lift the default scope). Each is
// optional; `children` and `all` are only ever `true`, so an absent one means off.

export interface FleetFilter {
  repo?: string;
  state?: SessionState[];
  children?: true;
  all?: true;
}

const { isFilledString, isArrayOf, isOneOf, isOptional } = guards;

const states = ['idle', 'running', 'waiting_user', 'ended'] as const;

const isState = (v: unknown): v is SessionState => isOneOf(v, states);

const isStates = (v: unknown): v is SessionState[] => isArrayOf(v, isState) && v.length > 0;

const isTrue = (v: unknown): v is true => v === true;

// The control-socket guard for `sessions.list` (create-control-socket.ts).
const isList = (v: Record<string, unknown>): boolean =>
  isFilledString(v['session']) &&
  isOptional(v['repo'], isFilledString) &&
  isOptional(v['state'], isStates) &&
  isOptional(v['children'], isTrue) &&
  isOptional(v['all'], isTrue);

// Whether any filter is given: the default scope applies only when none is.
const filtered = (f: FleetFilter): boolean =>
  f.repo !== undefined || f.state !== undefined || f.children === true;

// One value export per file (engineering.md § Code style).
export const fleetFilter: {
  states: typeof states;
  isState: typeof isState;
  isList: typeof isList;
  filtered: typeof filtered;
} = { states, isState, isList, filtered };
