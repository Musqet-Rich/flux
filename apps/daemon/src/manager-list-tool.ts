import { guards } from '@flux/protocol';

import { DaemonError } from './daemon-error.ts';
import { fleetFilter } from './manager/fleet-filter.ts';
import { renderFleet } from './manager/render-fleet.ts';
import type { Control } from './mcp-control.ts';

// The `flux_sessions_list` manager tool (ADR 0025; filters and default scope, ADR 0046 § 4). Its
// arguments are checked here with the socket's own guard, so a bad one gets a message that says
// what is wanted rather than the socket's bare `bad request`. The daemon picks the sessions
// (manager/fleet-scope.ts); manager/render-fleet.ts prints them.

const { isString } = guards;

const tool = {
  name: 'flux_sessions_list',
  description:
    'List sessions: id, title, harness, state, repo and branch, its context size and level (ok, high or red) when known, the Claude account it runs on and the 5-hour and weekly usage of that account with the time to each reset when known, its last report (done, blocked, question or progress, how long ago, and its status line), and under each session any question it is waiting on (its askId, question and any options). The scope is your children, the sessions you opened or that sit directly under you in the tree (the default, or `children: true`) or, with `all: true`, every session; the list ends by counting the sessions the scope hid, archived ones apart. `repo` (a repository name or path, matched as flux_session_open matches it) and `state` only narrow the scope, combined with AND: `state: "running"` lists your running children, `all: true, state: "running"` every running session. Archived sessions are left out unless you pass `all: true` (they are listed and marked archived) or a `state` that names `archived`. `children` and `all` together are refused. Read-only: it changes nothing and is not audited.',
  inputSchema: {
    type: 'object',
    properties: {
      repo: {
        type: 'string',
        description: 'Only sessions in this repository: a path or its name, as flux_session_open.',
      },
      state: {
        anyOf: [
          { type: 'string', enum: fleetFilter.states },
          { type: 'array', items: { type: 'string', enum: fleetFilter.states }, minItems: 1 },
        ],
        description:
          'Only sessions in this state, or in any of these states; `archived` matches archived sessions, whatever their state.',
      },
      children: {
        type: 'boolean',
        enum: [true],
        description:
          'true for your children (opened by you or under you): the default scope, named.',
      },
      all: {
        type: 'boolean',
        enum: [true],
        description: 'true to scope the list to every session, archived ones included.',
      },
    },
  },
};

const bad =
  'flux_sessions_list wants: repo a repository name or path; state one of idle, running, waiting_user, ended, archived, or a non-empty list of them; children true or all true, not both';

// Only the arguments given are forwarded, `false` counting as not given; one state is sent as a
// list of one.
const request = (session: string, input: Record<string, unknown>): Record<string, unknown> => {
  const { repo, state, children, all } = input;
  const out: Record<string, unknown> = {
    type: 'sessions.list',
    session,
    ...(repo === undefined ? {} : { repo }),
    ...(state === undefined ? {} : { state: isString(state) ? [state] : state }),
    ...(children === undefined || children === false ? {} : { children }),
    ...(all === undefined || all === false ? {} : { all }),
  };
  if (!fleetFilter.isList(out)) throw new DaemonError('bad_params', bad);
  return out;
};

const call = async (
  control: Control,
  session: string,
  input: Record<string, unknown>,
): Promise<string> => renderFleet(await control(request(session, input)), Date.now());

// One value export per file (engineering.md § Code style).
export const managerListTool: { tool: typeof tool; call: typeof call } = { tool, call };
