import type { ToolAnswer } from '../agent/agent.ts';
import { isQuiet } from '../push/is-quiet.ts';
import { team } from '../team/team.ts';
import type { FluxTool, ToolPlace } from './flux-tool.ts';
import { pushNote } from './push-note.ts';
import { settingOf } from './setting-of.ts';

// With the longest title it fits into one message in any language.
const most = 400;
const minute = 60_000;
const between = 5 * minute;

const refuse = (why: string): ToolAnswer => ({
  text: `The phone was not rung. ${why}`,
  failed: true,
});

const notYours =
  'Only the agent of the session itself can ring it. Tell that agent instead what the operator has to know.';
const notHere =
  'A session that reports to somebody does not ring the operator. Say it in your report, with `needs` as `operator`.';
const noText = '`text` has to be text that says what the operator has to know.';
const isOff = 'The operator has these notifications switched off. Say it in your reply.';

// One line, as a phone shows it, and with nothing in it that turns the writing round.
const lineOf = (text: string): string =>
  text
    .toWellFormed()
    .replaceAll(/[\u202A-\u202E\u2066-\u2069]/gu, '')
    .replaceAll(/[\p{Cc}\s]+/gu, ' ')
    .trim();

// Some signs show nothing by themselves.
const isSeen = (words: string): boolean => /[^\s\p{Cf}]/u.test(words);

const wordsIn = (text: unknown): { readonly words: string } | string => {
  const words = typeof text === 'string' ? lineOf(text) : '';
  if (!isSeen(words)) return noText;
  return words.length > most
    ? `\`text\` has ${String(words.length)} characters and may have ${String(most)} at most. Say it shorter, and put the rest in your reply.`
    : { words };
};

// It goes by the log, so a restart of fluxd does not begin it anew.
const tooSoon = ({ store, log }: ToolPlace): string | undefined => {
  const now = log.now();
  const last = pushNote.last(store, log.session, now - between);
  // A clock that was set back holds nothing up. Stamps never go back, so only the time tells of it.
  if (!last || last.time > now || last.time + between <= now) return undefined;
  const left = Math.round((last.time + between - now) / minute);
  return `You rang it less than 5 minutes ago. You can again in ${left <= 1 ? 'a minute' : `${String(left)} minutes`}. Say it in your reply.`;
};

const use: FluxTool['use'] = (place, input) => {
  const { log, store, isSubagent, write } = place;
  const role = team.roleNow(store, log.session);
  if (role === 'lead' || role === 'builder') return refuse(notHere);
  if (isSubagent) return refuse(notYours);
  const read = wordsIn(input['text']);
  if (typeof read === 'string') return refuse(read);
  const setting = settingOf(store, { sort: 'notifications' });
  if (setting?.['needs-you'] !== true) return refuse(isOff);
  const soon = tooSoon(place);
  if (soon !== undefined) return refuse(soon);
  write([log.entry('note', pushNote.of(read.words, log.state()?.turn?.id ?? ''))]);
  const goes = isQuiet(setting, log.now())
    ? 'The operator wants no notifications at the moment, so it is held and goes out once that is over, unless they were here by then. A later one takes its place.'
    : 'It goes out now to each device that has notifications on.';
  return { text: `${goes} It stands in the chat too.`, failed: false };
};

// Has an agent that nobody is above of ring the phone of the operator (6-director, 2).
export const pushTool: FluxTool = {
  name: 'flux_push',
  roles: ['director', 'ordinary'],
  onCard: {
    director:
      'To ring the phone of the operator, call `flux_push`. Only if you need them now. All else goes in your reply.',
  },
  about: () =>
    `Ring the phone of the operator. Only if you need them now and a reply in the chat is not enough: they are told anyway when you end your turn with a question. Say in your reply what it is about too. If you ring in a turn, the phone does not ring again for how that turn ends, unless it fails. Once in 5 minutes at the most. In their quiet hours it is held until those are over, and a later one takes its place. No passwords or keys.`,
  input: {
    type: 'object',
    properties: {
      text: {
        type: 'string',
        description: `What the operator has to know, in one sentence of at most ${String(most)} characters. It shows on a locked phone.`,
      },
    },
    required: ['text'],
    additionalProperties: false,
  },
  use,
};
