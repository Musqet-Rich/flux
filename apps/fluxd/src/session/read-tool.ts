import type { Place, SessionRow } from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { ToolAnswer } from '../agent/agent.ts';
import { quoteRule } from '../team/quote-rule.ts';
import { readMember } from '../team/read-member.ts';
import { readTeam } from '../team/read-team.ts';
import type { Reader } from '../team/reader.ts';
import { reportsOf } from '../team/reports-of.ts';
import { team } from '../team/team.ts';
import type { FluxTool, ToolPlace } from './flux-tool.ts';

const refuse = (text: string): ToolAnswer => ({ text, failed: true });

const notManager =
  'Only the Director and its Leads have a team to read about, and this session is neither.';
// The same for one that is not there: it says nothing about sessions that are not of this team.
const notInTeam =
  'No session of your team has that id. Call flux_read without "session" to see your team.';
const badSession = 'The session could not be read. Give its id, as text, or leave it out.';
const badBefore =
  'The place could not be read. Give "before" as an earlier answer named it, together with "session".';

// `log:number`. Nothing if it is none.
const placeIn = (text: unknown): Place | undefined => {
  const found = /^(?<log>[^:]+):(?<seq>\d{1,15})$/u.exec(typeof text === 'string' ? text : '');
  const { log, seq } = found?.groups ?? {};
  return ids.isLog(log) ? { log, seq: Number(seq) } : undefined;
};

const readerOf = (place: ToolPlace, manager: SessionRow): Reader => {
  const { store, box, log, reportsRead, isSubagent } = place;
  return {
    log: store,
    box,
    manager,
    now: log.now(),
    named: reportsOf.namedTo(store, manager.session, reportsRead),
    counts: !isSubagent,
  };
};

const use: FluxTool['use'] = (place, { session, before }) => {
  const { store, log, details, reportsRead, isSubagent } = place;
  const manager = team.row(store, log.session);
  if (!manager || !['director', 'lead'].includes(team.roleOf(store, manager))) {
    return refuse(notManager);
  }
  const [wanted, from] = [session ?? undefined, before ?? undefined];
  if (wanted !== undefined && typeof wanted !== 'string') return refuse(badSession);
  const start = placeIn(from);
  if (from !== undefined && (!start || wanted === undefined)) return refuse(badBefore);
  const reader = readerOf(place, manager);
  const row = wanted === undefined ? undefined : team.row(store, wanted);
  if (wanted !== undefined && !(row && team.isThere(row) && team.leads(store, manager, row))) {
    return refuse(notInTeam);
  }
  const { text, shown } = row ? readMember(reader, details, row, start) : readTeam(reader);
  // What only a subagent has read, the one that they are for may never hear of.
  if (!isSubagent) for (const id of shown) reportsRead.add(id);
  return { text: `${quoteRule}\n\n${text}`, failed: false };
};

const onCard =
  '`flux_read` shows your team: how each one stands, and its reports. Look there before you ask one how it gets on. What it shows counts as read by you.';

// Shows a manager its team, or one session of it (6-director, 2). It starts and changes nothing.
export const readTool: FluxTool = {
  name: 'flux_read',
  roles: ['director', 'lead'],
  onCard: { director: onCard, lead: onCard },
  leads: true,
  about: () =>
    'Look at your team. Without a session: how each open one stands, its reports that are new to you or its last one, and how this box does. With a session of your team, also what was said in it lately. It wakes and changes nothing, so look here instead of asking one how it gets on.',
  input: {
    type: 'object',
    properties: {
      session: {
        type: 'string',
        description: 'The id of one session of your team. Left out: all that are open.',
      },
      before: {
        type: 'string',
        description:
          'To read further back in what was said in that session: the place that the last answer named.',
      },
    },
    additionalProperties: false,
  },
  use,
};
