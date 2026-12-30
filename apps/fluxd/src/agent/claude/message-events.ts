import type { AgentEvent } from '../agent.ts';
import { list } from '../list.ts';
import { record } from '../record.ts';

type Message = Readonly<Record<string, unknown>>;
interface Within {
  readonly within?: string;
}

// A tool gives text, or a list of parts of which some are text.
const outputOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : list(content)
        .map((part) => record(part)['text'])
        .filter((part) => typeof part === 'string')
        .join('\n');

const fromAssistant = (part: Message, within: Within): readonly AgentEvent[] => {
  const { type, text, id, name, input } = part;
  if (type === 'text' && typeof text === 'string' && text !== '') {
    return [{ kind: 'text', text, ...within }];
  }
  return type === 'tool_use' && typeof id === 'string' && typeof name === 'string'
    ? [{ kind: 'tool-started', id, tool: name, input, ...within }]
    : [];
};

const fromUser = (part: Message, within: Within): readonly AgentEvent[] => {
  const { type, tool_use_id: id, content, is_error: failed } = part;
  return type === 'tool_result' && typeof id === 'string'
    ? [{ kind: 'tool-ended', id, output: outputOf(content), failed: failed === true, ...within }]
    : [];
};

const livePart = ({ event }: Message): readonly AgentEvent[] => {
  const { type, text } = record(record(event)['delta']);
  return type === 'text_delta' && typeof text === 'string' ? [{ kind: 'text-part', text }] : [];
};

// What the messages that carry content tell: `assistant`, `user` and `stream_event`.
export const messageEvents = (message: Message): readonly AgentEvent[] => {
  const { type, parent_tool_use_id: parent, local_command_source: command } = message;
  const within: Within = typeof parent === 'string' ? { within: parent } : {};
  if (type === 'stream_event') return within.within === undefined ? livePart(message) : [];
  const { content, model } = record(message['message']);
  const parts = list(content).map((part) => record(part));
  if (type === 'user') return parts.flatMap((part) => fromUser(part, within));
  // Written by Claude Code and not by a model: an error, which the end of the turn tells as well,
  // or the output of a command the person typed.
  const invented = model === '<synthetic>' && typeof command !== 'string';
  return invented ? [] : parts.flatMap((part) => fromAssistant(part, within));
};
