import type { ToolAnswer } from '../agent/agent.ts';
import { EntryRefusedError } from '../log/entry-refused-error.ts';
import { team } from '../team/team.ts';
import type { FluxTool, ToolPlace } from './flux-tool.ts';
import { type SendTargets, sendTargets } from './send-targets.ts';
import { sentWords } from './sent-words.ts';
import { tooLong } from './too-long.ts';
import { withdrawOrders } from './withdraw-orders.ts';

const refuse = (text: string): ToolAnswer => ({ text: `Nothing was sent. ${text}`, failed: true });

const notYours =
  'Only the main agent can give an order, as it has to know what its team was told. Tell it what you would have sent.';
const notManager =
  'Only the Director and its Leads give orders, and this session is neither. Say what is needed at the end of your turn.';
const noMessage = 'The message is missing. Say in "message" what is to be done.';
const badMode = 'The mode could not be read. Give "steer" or "queue", or leave it out.';

const badToKnow = '"onlyToKnow" could not be read. Say true, or leave it out.';
const neverSteer =
  'What is only to be known is never read in the middle of a turn. Leave "mode" out, or leave "onlyToKnow" out if it is to act on it now.';

const badFresh = '"fresh" could not be read. Say true, or leave it out.';
const notBoth =
  'What is only to be known begins no turn, so it cannot clear a context. Leave "fresh" or "onlyToKnow" out.';

// git and GitHub are asked first, and what they say is what the manager has to hear.
const untilCleared = 40_000;

interface Order {
  readonly message: string;
  readonly mode: 'steer' | 'queue';
  readonly isToKnow: boolean;
  readonly isFresh: boolean;
}

// What is to be sent, or what is wrong with it.
const orderIn = ({
  message,
  mode: given,
  onlyToKnow,
  fresh,
}: Readonly<Record<string, unknown>>): Order | string => {
  if (typeof message !== 'string' || message.trim() === '') return noMessage;
  if (typeof (onlyToKnow ?? false) !== 'boolean') return badToKnow;
  if (typeof (fresh ?? false) !== 'boolean') return badFresh;
  const isToKnow = onlyToKnow === true;
  const isFresh = fresh === true;
  if (isToKnow && isFresh) return notBoth;
  const mode = given ?? (isToKnow ? 'queue' : 'steer');
  if (mode !== 'steer' && mode !== 'queue') return badMode;
  return isToKnow && mode === 'steer' ? neverSteer : { message, mode, isToKnow, isFresh };
};

const needsOf = (isToKnow: boolean, isFresh: boolean): readonly string[] | undefined => {
  if (isToKnow) return ['only-to-know'];
  return isFresh ? ['fresh'] : undefined;
};

// Gives the order to each, and says what came of it for each.
const giveTo = async (
  place: ToolPlace,
  { rows, words }: SendTargets,
  { message, mode, isToKnow, isFresh }: Order,
): Promise<ToolAnswer> => {
  const before = rows.map((row) => sentWords.lookAt(place, row));
  const order = {
    name: 'session.send',
    args: {
      message: { text: message },
      mode,
      ...(isToKnow && { onlyToKnow: true }),
      ...(isFresh && { fresh: true }),
      ...(rows.length > 1 && { sentTo: rows.length }),
    },
    // A box without the one would start a turn, and without the other clear nothing.
    needs: needsOf(isToKnow, isFresh),
  } as const;
  const { name, args, needs } = order;
  const orders = rows.map(({ session: to }) => ({ to, name, args, needs }));
  const came = await place.orders(orders, isFresh ? untilCleared : undefined);
  const lines = before.flatMap((target, at) => {
    const one = came[at];
    if (!one) return [];
    const { id, result } = one;
    return [
      sentWords.lineFor(place, target, { id, result, isFresh, mode: isToKnow ? 'to know' : mode }),
    ];
  });
  return {
    text: [...lines.map(({ text }) => text), ...words].join('\n'),
    failed: lines.every(({ isSent }) => !isSent),
  };
};

const use: FluxTool['use'] = async (place, input) => {
  const { store, log, isSubagent } = place;
  if (isSubagent) return refuse(notYours);
  const manager = team.row(store, log.session);
  if (!manager || !['director', 'lead'].includes(team.roleOf(store, manager))) {
    return refuse(notManager);
  }
  if ((input['withdraw'] ?? undefined) !== undefined) return withdrawOrders(place, manager, input);
  const order = orderIn(input);
  if (typeof order === 'string') return refuse(order);
  const targets = sendTargets.read(place, manager, input['to'], !order.isToKnow);
  if (typeof targets === 'string') return refuse(targets);
  if (targets.rows.length === 0) return refuse(targets.words.join('\n'));
  try {
    return await giveTo(place, targets, order);
  } catch (error) {
    if (error instanceof EntryRefusedError) return refuse(tooLong);
    throw error;
  }
};

const onCard = (whom: string): string =>
  `\`flux_send\` gives an order to ${whom}, to several or to all. One at work reads it within its turn. With "fresh" its context is cleared first, so say all that it needs.`;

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
    'Give an order to one session of your team, to several, or to all that report to you. Each gets it as a message from you: one that is at work reads it in the middle of its turn, and any other begins a turn with it, also one that was stopped. "all" leaves out those that the operator stopped. The answer has a line for each. It says nothing of what comes of the order: that comes with the report of that session. With "fresh" its context is cleared first, in one go with the order. With "onlyToKnow" it only hears of something, and nobody starts. An order that its agent does not have yet can be withdrawn. No files can go with it, so name their full paths in the message.',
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
      onlyToKnow: {
        type: 'boolean',
        description:
          'Say true for what it is only to know, such as a decision that touches its work later. It begins no turn. It gets it in front of the next message that begins one, whoever sends that, or never if none comes within 24 hours.',
      },
      fresh: {
        type: 'boolean',
        description:
          'Say true to have it begin anew with this order, for work that has nothing to do with what it did before. It then knows nothing of its task, its branch or what was decided. It is refused, and nothing is cleared or sent, while it is at work, while messages wait for it, while its worktree has changes without a commit, or while a pull request of it is open.',
      },
      withdraw: {
        type: ['string', 'array'],
        items: { type: 'string' },
        description:
          'In place of all else here: the id of an order to take back, or a list. The answer to an order names its id for as long as that is possible.',
      },
    },
    additionalProperties: false,
  },
  use,
};
