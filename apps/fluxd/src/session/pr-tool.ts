import type { PullRequest, PullRequestConflict } from '@flux/protocol';

import type { ToolAnswer } from '../agent/agent.ts';
import { lookWords } from '../pull-requests/look-words.ts';
import { pullRequestId } from '../pull-requests/pull-request-id.ts';
import type { Look, LookCame } from '../pull-requests/pull-request-looks.ts';
import { troubleWords } from '../pull-requests/trouble-words.ts';
import type { FluxTool, ToolPlace } from './flux-tool.ts';
import { latestRequests } from './latest-requests.ts';
import { type PrWishes, prWishes } from './pr-wishes.ts';
import { whoseRequest } from './whose-request.ts';

const answer = (text: string): ToolAnswer => ({ text, failed: false });
const refuse = (text: string): ToolAnswer => ({
  text: `You wait for nothing new. ${text}`,
  failed: true,
});

const notYours =
  'Only the main agent can wait for a pull request or end that, as it is the one that is told. Tell it which one, or use "look".';

const tooMany =
  'You wait for as many as one session can. End the wait for one of them with "stop", or end your turn and wait for this one once you hear of another.';

const minute = 60_000;

const allOf = ({ log }: ToolPlace): readonly PullRequest[] => log.state()?.pullRequests ?? [];
const mineOf = (place: ToolPlace, id: string): PullRequest | undefined =>
  allOf(place).find((one) => pullRequestId.isSame(one.id, id));

const why = (came: Exclude<LookCame, Look>): string =>
  came === 'later' || came === 'limited'
    ? 'Flux cannot ask GitHub at the moment, as it did not answer or was asked too much. Try again later.'
    : `Flux cannot look at it now: ${troubleWords[came]}.`;

const states = { open: 'is open', merged: 'is merged', closed: 'was closed without a merge' };

const agoText = (ms: number): string => {
  const minutes = Math.floor(ms / minute);
  if (minutes < 1) return 'less than a minute ago';
  return minutes === 1 ? 'a minute ago' : `${String(minutes)} minutes ago`;
};

const standsText = ({ log }: ToolPlace, id: string, { seen, details, at }: Look): string =>
  `${id} ${states[seen.state]}. ${lookWords.stands(seen, details)} GitHub said so ${agoText(log.now() - at)}.`;

// One that is asked about all the time was seen within the last minute or so. Any other is looked at now.
const look = async (place: ToolPlace, id: string): Promise<ToolAnswer> => {
  const { pullRequests, log } = place;
  const last = pullRequests.last(id);
  const isNew =
    last !== undefined && (last.seen.state === 'merged' || log.now() - last.at < 2 * minute);
  const came = isNew ? last : await pullRequests.look(id);
  if (typeof came !== 'string') return answer(standsText(place, id, came));
  const before = last ? ` When it was last seen: ${standsText(place, id, last)}` : '';
  return { text: `${why(came)}${before}`, failed: true };
};

// Writes this one in its place, or behind all others. Gives back whether it did: not if one that is waited
// for would have to go for it, as nobody would hear of that one.
const put = (place: ToolPlace, next: PullRequest): boolean => {
  const all = allOf(place);
  const at = all.findIndex(({ id }) => id === next.id);
  const now = at < 0 ? [...all, next] : all.with(at, next);
  const kept = latestRequests(now);
  if (now.some((one) => one.waits && !kept.includes(one))) return false;
  place.write([place.log.change({ pullRequests: [...kept] })]);
  return true;
};

const stop = (place: ToolPlace, id: string): ToolAnswer => {
  const mine = mineOf(place, id);
  if (mine?.waits !== true) return answer(`You do not wait for ${id}, so nothing was changed.`);
  put(place, { ...mine, waits: false, wait: null });
  return answer(`You do not wait for ${id} any more.`);
};

const isOver = (id: string, state: 'merged' | 'closed'): ToolAnswer =>
  answer(`${id} ${states[state]} already, so there is nothing to wait for.`);

const waiting = (id: string, { commit, check }: PrWishes, now: string): string => {
  const about =
    commit === null
      ? 'its checks have ended'
      : `the checks of ${lookWords.commit(commit)} have ended`;
  const among = check === null ? '' : `, with ${lookWords.nameIn(check)} among them`;
  return `You wait for ${id}. ${now}A message from Flux tells you once ${about}${among}, once it is merged or closed, a review asks for changes or it has conflicts, and after 2 hours at the latest. End your turn, and do not ask GitHub yourself meanwhile.`;
};

// For one with conflicts that it was told of: a message about them would only make it wait again.
const stuck = (id: string, { commit }: PullRequestConflict, now: string): string => {
  const last =
    typeof commit === 'string' ? ` with ${lookWords.commit(commit)} as its last commit` : '';
  return `You wait for ${id}. ${now}If you have pushed since, all is as usual: a message from Flux tells you what becomes of it. If not, you were told already that it has conflicts with its base branch${last}. While that stands, Flux tells you nothing about its checks: you hear only that it was merged or closed, that a review asks for changes, or that 2 hours are over. So settle the conflicts and push. If you cannot, say so at the end of your turn, and what it needs. End your turn, and do not ask GitHub yourself meanwhile.`;
};

// Conflicts that it was told of, unless it waits for another commit than the one that has them.
const toldOf = (
  { conflict }: PullRequest,
  { commit }: PrWishes,
): PullRequestConflict | undefined => {
  if (conflict?.told !== true) return undefined;
  const its = conflict.commit?.toLowerCase() ?? '';
  return its === '' || its.startsWith(commit?.toLowerCase() ?? '') ? conflict : undefined;
};

// It never holds up the turn for what is waited for. Only one that the session does not have, or that was
// closed, is looked at first, with the next question to GitHub.
const wait = async (place: ToolPlace, wishes: PrWishes): Promise<ToolAnswer> => {
  const { pullRequests, log } = place;
  const { commit, check } = wishes;
  const known = mineOf(place, wishes.id);
  const id = known?.id ?? wishes.id;
  if (known?.state === 'merged') return isOver(id, 'merged');
  const whose = known ? undefined : whoseRequest(place, id);
  if (whose !== undefined) return refuse(whose);
  const came = known?.state === 'open' ? undefined : await pullRequests.look(id);
  if (typeof came === 'string') return refuse(why(came));
  if (came && came.seen.state !== 'open') return isOver(id, came.seen.state);
  // Something else may have happened by then.
  const mine = mineOf(place, id);
  const whoseNow = mine ? undefined : whoseRequest(place, id);
  if (whoseNow !== undefined) return refuse(whoseNow);
  const next: PullRequest = {
    ...(mine ?? { id }),
    ...(came && { ...came.seen, trouble: null, troubleSince: null }),
    state: 'open',
    waits: true,
    wait: { since: log.now(), commit, check },
  };
  if (!put(place, next)) return refuse(tooMany);
  const last = pullRequests.last(id);
  const now = last ? `Now: ${standsText(place, id, last)} ` : '';
  const conflict = toldOf(next, wishes);
  return answer(conflict ? stuck(id, conflict, now) : waiting(id, wishes, now));
};

const use: FluxTool['use'] = (place, input) => {
  const remote = place.log.state()?.repo?.remote ?? undefined;
  const wishes = prWishes(input, remote);
  if (typeof wishes === 'string') return refuse(wishes);
  if (wishes.does === 'look') return look(place, wishes.id);
  if (place.isSubagent) return refuse(notYours);
  return wishes.does === 'stop' ? stop(place, wishes.id) : wait(place, wishes);
};

// Has Flux tell a session what becomes of a pull request (6-director, 2).
export const prTool: FluxTool = {
  name: 'flux_pr',
  onCard: {
    builder:
      'To wait for a pull request, call `flux_pr` and end your turn: Flux tells you what became of it. Never ask GitHub again and again, and never wait in a loop.',
  },
  about: () =>
    'Wait for a pull request on GitHub. Use this in place of `gh pr checks --watch`, or of asking again and again. It answers at once, and you end your turn: a message from Flux begins the next one once all checks of the last commit have ended, passed or not, once it is merged or closed, a review asks for changes or it has conflicts, or after 2 hours. The message says which, with the names of the checks that failed, and the wait is over. You are not told of the same conflicts again before 2 hours are over: settle them and push before you wait again. A new wait for the same one takes the place of the old. The answer also says how it stands now.',
  input: {
    type: 'object',
    properties: {
      pr: {
        type: ['string', 'number'],
        description:
          'Its address, or a name such as team/web#12. The number alone for one in the repo that this session works in.',
      },
      commit: {
        type: 'string',
        description:
          'The commit whose checks you wait for, such as the one that you just pushed. You are told if another one is the last. Leave it out for whichever is the last.',
      },
      check: {
        type: 'string',
        description:
          'The name of a check that has to be among them, for one that starts late. Mostly not needed.',
      },
      stop: { type: 'boolean', description: 'Say true to wait for it no more.' },
      look: { type: 'boolean', description: 'Say true to see only how it stands, and not wait.' },
    },
    required: ['pr'],
    additionalProperties: false,
  },
  use,
};
