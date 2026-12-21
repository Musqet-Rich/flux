import { guards } from '@flux/protocol';

import { DaemonError } from './daemon-error.ts';
import { renderFleet } from './manager/render-fleet.ts';
import type { Control } from './mcp-control.ts';

// `flux_read(target?, full?)` (ADR 0063 § 2), the one read a Director or Lead has, folding
// flux_sessions_list, flux_session_read and flux_events_read. No target lists the caller's
// children with each one's last report in full (`sessions.list`, manager/render-fleet.ts); a
// target gives its digest, the turn in flight first (`session.read`, manager/read-target.ts);
// `full` gives the logged events themselves, payloads in full, of the target or, with none, of
// every session in the caller's reach (`events.read`, manager-events.ts). The box checks the
// scope of each, so a target outside it is refused there.

const { isRecord, isString } = guards;

const tool = {
  name: 'flux_read',
  description:
    'Read the sessions under you. With no `target`: your children, one line each (id, state, harness, branch, title, context size, account usage), then its last report in full (kind, how long ago, status, needs and next) and any question it is waiting on, and a line counting what the scope hid. With a `target` (a session id in your reach): its digest, opening with what it is doing (state, the message its turn is on and how long ago, anything held or queued), its context, the short text of its last 40 events, then its newest reply in full. With `full: true`: the logged reports, notifies, replies and state changes themselves, payloads in full (a reply up to 20,000 characters), newest 50 oldest first, of the target or, with no target, of every session in your reach. Read-only: it changes nothing.',
  inputSchema: {
    type: 'object',
    properties: {
      target: { type: 'string', description: "A session's id; omit to list your children." },
      full: {
        type: 'boolean',
        description: 'true for the events themselves, payloads in full.',
      },
    },
  },
};

const bad = 'flux_read wants: target a session id; full true or false';

// A model filling optional fields sends null for one it means to leave out.
const parse = (input: Record<string, unknown>): { target?: string; full: boolean } => {
  const target = input['target'] ?? undefined;
  const full = input['full'] ?? false;
  if ((target !== undefined && (!isString(target) || target === '')) || typeof full !== 'boolean')
    throw new DaemonError('bad_params', bad);
  return { ...(target === undefined ? {} : { target }), full };
};

const textOf = (result: unknown, key: string, none: string): string =>
  isRecord(result) && isString(result[key]) ? result[key] : none;

const call = async (
  control: Control,
  session: string,
  input: Record<string, unknown>,
): Promise<string> => {
  const { target, full } = parse(input);
  if (full) {
    const result = await control({
      type: 'events.read',
      session,
      ...(target === undefined ? {} : { target }),
    });
    return textOf(result, 'text', '(no events)');
  }
  if (target === undefined)
    return renderFleet(await control({ type: 'sessions.list', session }), Date.now());
  return textOf(await control({ type: 'session.read', session, target }), 'digest', '(no digest)');
};

// One value export per file (engineering.md § Code style).
export const managerReadTool: { tool: typeof tool; call: typeof call } = { tool, call };
