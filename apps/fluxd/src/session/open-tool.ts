import type { CommandResult, TeamRole } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { ToolAnswer } from '../agent/agent.ts';
import { EntryRefusedError } from '../log/entry-refused-error.ts';
import { team } from '../team/team.ts';
import type { FluxTool, ToolPlace } from './flux-tool.ts';
import { type OpenPlace, openPlace } from './open-place.ts';
import { openWishes } from './open-wishes.ts';
import { quotedName } from './quoted-name.ts';
import { settingOf } from './setting-of.ts';

// Whom a manager opens.
interface Under {
  readonly role: TeamRole;
  readonly name: string;
  readonly reportsTo: string;
}

const refuse = (text: string): ToolAnswer => ({
  text: `Nothing was opened. ${text}`,
  failed: true,
});

const notYours =
  'Only the main agent can open a session, as it is the one that the session reports to. Tell it what you would have opened.';
const notManager =
  'Only the Director and its Leads open sessions, and this session is neither. Do the work yourself, or say what else is needed at the end of your turn.';
const tooLong =
  'The message is too long. Put the long part into a file, and name the full path of that file in the message.';

const underOf = ({ store, log: { session } }: ToolPlace): Under | undefined => {
  const role = team.roleNow(store, session);
  if (role === 'director') return { role: 'lead', name: 'Lead', reportsTo: 'director' };
  return role === 'lead' ? { role: 'builder', name: 'Builder', reportsTo: session } : undefined;
};

// How many of its places are taken.
const placesOf = ({ store }: ToolPlace, { name, reportsTo }: Under): string => {
  const open = team.openUnder(store, reportsTo).length;
  const limit = settingOf(store, { sort: 'team-limit' });
  const most = limit === null ? '' : ` of at most ${String(limit)}`;
  return `Open ${name}s under you: ${String(open)}${most}.`;
};

const whyRefused = (place: ToolPlace, under: Under, code: string): string => {
  const reasons = new Map([
    [
      'team_full',
      `${placesOf(place, under)} Give the work to one of them, or ask the operator to settle one that is done.`,
    ],
    ['wrong_agent', `An agent of that kind may not be a ${under.name}. Leave "agent" out.`],
    [
      'no_manager',
      'This session is settled or deleted, so none can report to it. Tell the operator.',
    ],
    ['not_a_lead', notManager],
    ['not_allowed', notManager],
    [
      'not_possible',
      'This box cannot start it like that: the folder is not there, or the message is too long.',
    ],
  ]);
  return (
    reasons.get(code) ??
    'This box could not do it. Try it once more, and if that fails too, tell the operator.'
  );
};

const answerFor = (
  place: ToolPlace,
  under: Under,
  { title, text, result }: { title: string; text: string; result: CommandResult | undefined },
): ToolAnswer => {
  if (!result) {
    return {
      text: `${quotedName(title)} is asked for, and this box opens it as soon as it can. Do not ask for it again.`,
      failed: false,
    };
  }
  const { state, code, answer } = result;
  if (state !== 'done' || !commands.isAnswer('session.open', answer)) {
    return refuse(whyRefused(place, under, code ?? ''));
  }
  return {
    text: `Opened the ${under.name} ${quotedName(title)}. Its id is ${answer.session}. ${text} ${placesOf(place, under)}`,
    failed: false,
  };
};

const use: FluxTool['use'] = async (place, input) => {
  if (place.isSubagent) return refuse(notYours);
  const under = underOf(place);
  if (!under) return refuse(notManager);
  const wishes = openWishes(place, under.role, input);
  if (typeof wishes === 'string') return refuse(wishes);
  const where: OpenPlace | { refused: string } = await openPlace(place, input);
  if ('refused' in where) return refuse(where.refused);
  const { reportsTo } = under;
  try {
    const result = await place.order({
      to: place.box,
      name: 'session.open',
      args: { ...wishes, ...where.args, reportsTo },
      needs: where.needs,
    });
    return answerFor(place, under, { title: wishes.title, text: where.text, result });
  } catch (error) {
    if (error instanceof EntryRefusedError) return refuse(tooLong);
    throw error;
  }
};

const onCard = (whom: string): string =>
  `\`flux_open\` opens ${whom} that reports to you. Its first message has to hold all it needs, as it knows nothing of yours.`;

// Opens a session that reports to the one that asks (6-director, 2).
export const openTool: FluxTool = {
  name: 'flux_open',
  roles: ['director', 'lead'],
  onCard: { director: onCard('a Lead'), lead: onCard('a Builder') },
  leads: true,
  about: () =>
    'Open a new session that reports to you: a Lead if you are the Director, a Builder if you are a Lead. It begins with your message at once, and knows nothing else of what you know, so say all it needs: the task, what is decided already, what it must not touch, and when it is done. In a repo it gets a worktree and a branch of its own. The answer has its id.',
  input: {
    type: 'object',
    properties: {
      message: { type: 'string', description: 'The first message to it.' },
      title: {
        type: 'string',
        description: 'A few words for the list of sessions. Left out, the message gives them.',
      },
      repo: {
        type: 'string',
        description:
          'The repo it works in: a name such as web, team/web or example.com/team/web, the address of its remote, or its full folder on this box. One that this box lacks is cloned from its address. Left out, it works in the folder that holds all repos.',
      },
      branch: {
        type: 'string',
        description:
          'A branch that is there already, to start from. Left out: a new one from the default branch.',
      },
      worktree: {
        type: 'boolean',
        description:
          'Say false to have it work in the folder of the repo as it is, such as only to read there. Left out, it gets a worktree.',
      },
      agent: { type: 'string', description: 'The kind of agent. Left out: claude.' },
      model: { type: 'string', description: 'Left out: what the operator has set.' },
      effort: { type: 'string', description: 'Left out: what the operator has set.' },
    },
    required: ['message'],
    additionalProperties: false,
  },
  use,
};
