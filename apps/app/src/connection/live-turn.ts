import type { TopicData } from '@flux/protocol';

type Stream = TopicData['stream'];
export type ToolCall = TopicData['tool'];

// What the running turn shows before it is in the log. All of it is lost with the line, and the box
// sends it anew from the start (2-messages-versions, 2.3).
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
  const known = live.tools.some(({ id }) => id === tool.id);
  const tools = known
    ? live.tools.map((one) => (one.id === tool.id ? tool : one))
    : [...live.tools, tool];
  return { ...live, tools };
};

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
  pieceEnded: typeof pieceEnded;
  turnEnded: typeof turnEnded;
} = { none, wrote, used, pieceEnded, turnEnded };
