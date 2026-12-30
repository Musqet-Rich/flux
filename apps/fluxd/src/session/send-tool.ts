import type { ToolAnswer } from '../agent/agent.ts';
import { EntryRefusedError } from '../log/entry-refused-error.ts';
import { team } from '../team/team.ts';
import type { FluxTool } from './flux-tool.ts';
import { sendTargets } from './send-targets.ts';
import { sentWords } from './sent-words.ts';
import { tooLong } from './too-long.ts';

const refuse = (text: string): ToolAnswer => ({ text: `Nothing was sent. ${text}`, failed: true });

const notYours =
  'Only the main agent can give an order, as it has to know what its team was told. Tell it what you would have sent.';
const notManager =
  'Only the Director and its Leads give orders, and this session is neither. Say what is needed at the end of your turn.';
const noMessage = 'The message is missing. Say in "message" what is to be done.';
const badMode = 'The mode could not be read. Give "steer" or "queue", or leave it out.';

const use: FluxTool['use'] = async (place, { to, message, mode: given }) => {
  const { store, log, isSubagent } = place;
  if (isSubagent) return refuse(notYours);
  const manager = team.row(store, log.session);
  if (!manager || !['director', 'lead'].includes(team.roleOf(store, manager))) {
    return refuse(notManager);
  }
  if (typeof message !== 'string' || message.trim() === '') return refuse(noMessage);
  const mode = given ?? 'steer';
  if (mode !== 'steer' && mode !== 'queue') return refuse(badMode);
  const targets = sendTargets.read(place, manager, to);
  if (typeof targets === 'string') return refuse(targets);
  const { rows, words } = targets;
  if (rows.length === 0) return refuse(words.join('\n'));
  const before = rows.map((row) => sentWords.lookAt(place, row));
  const args = {
    message: { text: message },
    mode,
    ...(rows.length > 1 && { sentTo: rows.length }),
  } as const;
  try {
    const came = await place.orders(
      rows.map(({ session }) => ({ to: session, name: 'session.send', args })),
    );
    const lines = before.flatMap((target, at) => {
      const one = came[at];
      return one ? [sentWords.lineFor(place, target, { ...one, mode })] : [];
    });
    return {
      text: [...lines.map(({ text }) => text), ...words].join('\n'),
      failed: lines.every(({ isSent }) => !isSent),
    };
  } catch (error) {
    if (error instanceof EntryRefusedError) return refuse(tooLong);
    throw error;
  }
};

const onCard = (whom: string): string =>
  `\`flux_send\` gives an order to ${whom}, to several or to all. One that is at work reads it in the middle of its turn.`;

// Gives an order to sessions of the team (6-director, 3.2).
export const sendTool: FluxTool = {
  name: 'flux_send',
  roles: ['director', 'lead'],
  onCard: {
    director: `${onCard('one of your Leads')} It can also go to a Builder of a Lead, by its id, and then that Lead hears nothing of it.`,
    lead: onCard('one of your Builders'),
  },
  leads: true,
  about: () =>
    'Give an order to one session of your team, to several, or to all that report to you. Each gets it as a message from you: one that is at work reads it in the middle of its turn, and any other begins a turn with it, also one that was stopped. "all" leaves out those that the operator stopped. The answer has a line for each. It says nothing of what comes of the order: that comes with the report of that session. No files can go with it, so name their full paths in the message.',
  input: {
    type: 'object',
    properties: {
      to: {
        type: ['string', 'array'],
        items: { type: 'string' },
        description:
          'The id of a session, a list of ids, or "all" for every open session that reports to you, but for those that the operator stopped.',
      },
      message: { type: 'string', description: 'The order.' },
      mode: {
        type: 'string',
        enum: ['steer', 'queue'],
        description:
          'Say "queue" to have it wait until the turn that runs is over. Left out: steer, so it is read in that turn.',
      },
    },
    required: ['to', 'message'],
    additionalProperties: false,
  },
  use,
};
