import type { SessionRow } from '@flux/protocol';

import type { ToolAnswer } from '../agent/agent.ts';
import { team } from '../team/team.ts';
import type { FluxTool, ToolPlace } from './flux-tool.ts';
import { sendTargets } from './send-targets.ts';
import { stopForManager } from './stop-for-manager.ts';
import { updatedWords } from './updated-words.ts';
import { type UpdateWishes, updateWishes } from './update-wishes.ts';
import { whyNotUpdated } from './why-not-updated.ts';

const refuse = (text: string): ToolAnswer => ({
  text: `Nothing was changed. ${text}`,
  failed: true,
});

const notYours =
  'Only the main agent can do this, as it has to know what became of its team. Tell it what you would have changed.';
const notManager =
  'Only the Director and its Leads change sessions, and this session is neither. Say what is needed at the end of your turn.';
const itself =
  'That is your own session, and only the operator can do this with it. Say so at the end of your turn.';
const notInTeam = 'No session of your team has that id.';

// How long to wait until its agent is gone and its worktree was looked at, in milliseconds.
const within = 30_000;

// Gives it its title and closes it or brings it back: all of that, or nothing.
const change = async (
  place: ToolPlace,
  row: SessionRow,
  { title, closed }: UpdateWishes,
): Promise<ToolAnswer> => {
  const { session } = row;
  const args = { ...(title !== undefined && { title }), ...(closed !== undefined && { closed }) };
  // A stop takes a while, and somebody may have closed it meanwhile.
  const before = team.row(place.store, session) ?? row;
  const [came] = await place.orders([{ to: session, name: 'session.update', args }], within);
  const result = came?.result;
  if (!result) {
    const text =
      'It is asked for, and this box does it as soon as it can. Do not ask for it again.';
    return { text, failed: false };
  }
  if (result.state !== 'done') {
    return { text: whyNotUpdated.words(place, session, result.code ?? ''), failed: true };
  }
  const now = team.row(place.store, session);
  const isStopped = sendTargets.isStopped(place, session);
  return {
    text: updatedWords.done({ before, now, isStopped }, { title, closed }, result),
    failed: false,
  };
};

const use: FluxTool['use'] = async (place, input) => {
  const { store, log, isSubagent } = place;
  if (isSubagent) return refuse(notYours);
  const manager = team.row(store, log.session);
  if (!manager || !['director', 'lead'].includes(team.roleOf(store, manager))) {
    return refuse(notManager);
  }
  const wishes = updateWishes(input);
  if (typeof wishes === 'string') return refuse(wishes);
  if (wishes.session === manager.session) return refuse(itself);
  const row = team.row(store, wishes.session);
  if (!row || !team.leads(store, manager, row)) return refuse(notInTeam);
  if (!team.isThere(row)) return refuse('It was deleted, and only the operator can bring it back.');
  const why = whyNotUpdated.ahead(place, row, wishes);
  if (why !== undefined) return refuse(whyNotUpdated.words(place, row.session, why));
  const { title, closed, isStop } = wishes;
  const isMore = title !== undefined || closed !== undefined;
  const name = sendTargets.nameOf(row);
  const stopped = isStop ? await stopForManager(place, row) : undefined;
  if (stopped && (!isMore || !stopped.isOver)) {
    const left = isMore ? ` ${updatedWords.left(wishes)} Ask for that again once it is over.` : '';
    return { text: `${name}: ${stopped.text}${left}`, failed: !stopped.isOver };
  }
  const { text, failed } = await change(place, row, wishes);
  if (failed && !stopped) return refuse(text);
  const left = failed ? `${updatedWords.left(wishes)} ` : '';
  const before = stopped ? `${stopped.text} ` : '';
  return { text: `${name}: ${before}${left}${text}`, failed };
};

const onCard = (whom: string): string =>
  `\`flux_update\` renames, stops or closes ${whom}, or brings it back. Close one that you need no more, as only so many can be open.`;

// Changes one session of the team (6-director, 3.4).
export const updateTool: FluxTool = {
  name: 'flux_update',
  roles: ['director', 'lead'],
  onCard: {
    director: onCard('one of your Leads or a Builder of theirs'),
    lead: onCard('one of your Builders'),
  },
  leads: true,
  about: () =>
    'Change one session of your team: give it a title, stop its turn, close it, or bring back one that is closed. Closing settles it: its agent and all that it left running end, and its worktree goes if all its pull requests are merged and nothing in it would be lost. The answer says whether it went, or why it stays. It is refused while it works, while a message waits for it, while it asks something or needs the operator, or while a Lead has open Builders. Its reports are still given to you. With several of these at once, it is stopped first, and then the rest is done, all of it or nothing.',
  input: {
    type: 'object',
    properties: {
      session: { type: 'string', description: 'The id of the session.' },
      title: {
        type: 'string',
        description:
          'A few words for the list of sessions. Refused if the operator gave it its title: only the operator changes that one.',
      },
      stop: {
        type: 'boolean',
        description: 'Say true to stop the turn that runs, and what it runs.',
      },
      close: { type: 'boolean', description: 'Say true once its work is done.' },
      open: {
        type: 'boolean',
        description:
          'Say true to bring back one that is closed. It counts as open again, and begins no turn.',
      },
    },
    required: ['session'],
    additionalProperties: false,
  },
  use,
};
