import type { TopicData } from '@flux/protocol';

type Stream = TopicData['stream'];
export type ToolCall = TopicData['tool'];

// What the running turn shows before it is in the log. When the line breaks, the box sends anew what is
// being written, and the tools that run then (2-messages-versions, 2.3).
export interface LiveTurn {
  // The piece the agent is writing. Once whole it comes as `msg.agent`.
  writing?: { turn: string; text: string } | undefined;
  // In the order they started, until the turn ends.
  tools: readonly ToolCall[];
}

const none: LiveTurn = { tools: [] };

// `at` says where the text belongs. If some before it is missing, nothing is shown rather than a
// text with a gap: the whole piece comes in the end.
const wrote = (live: LiveTurn, { turn, at, text }: Stream): LiveTurn => {
  const before = live.writing?.turn === turn ? live.writing.text : '';
  if (at > before.length) return { ...live, writing: undefined };
  return { ...live, writing: { turn, text: before.slice(0, at) + text } };
};

const used = (live: LiveTurn, tool: ToolCall): LiveTurn => {
  // Another turn may have the same id.
  const isIt = ({ turn, id }: ToolCall): boolean => turn === tool.turn && id === tool.id;
  const known = live.tools.some(isIt);
  const tools = known ? live.tools.map((one) => (isIt(one) ? tool : one)) : [...live.tools, tool];
  return { ...live, tools };
};

// The line broke. Nobody says again how a tool ended, so those that are over stay. Of the others nobody
// knows any more whether they run.
const broke = ({ tools }: LiveTurn): LiveTurn => ({
  tools: tools.filter(({ state }) => state !== 'running'),
});

// An entry copied late may be of a turn long over, and says nothing about the one that runs.
const pieceEnded = (live: LiveTurn, turn: string): LiveTurn =>
  live.writing?.turn === turn ? { ...live, writing: undefined } : live;

const turnEnded = (live: LiveTurn, turn: string): LiveTurn => ({
  ...pieceEnded(live, turn),
  tools: live.tools.filter((tool) => tool.turn !== turn),
});

export const liveTurn: {
  none: LiveTurn;
  wrote: typeof wrote;
  used: typeof used;
  broke: typeof broke;
  pieceEnded: typeof pieceEnded;
  turnEnded: typeof turnEnded;
} = { none, wrote, used, broke, pieceEnded, turnEnded };
