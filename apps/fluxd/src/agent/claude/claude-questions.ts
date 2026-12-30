import type { AgentEvent, AgentStart, PermissionAnswer } from '../agent.ts';
import { record } from '../record.ts';
import { type ClaudeHooks, claudeHooks } from './claude-hooks.ts';
import { toolServer } from './tool-server.ts';

type Message = Readonly<Record<string, unknown>>;

export interface ClaudeQuestions {
  // See `ClaudeHooks`.
  readonly hooks: ClaudeHooks['events'];
  // Takes what the agent does, before anybody else hears of it.
  readonly seen: (event: AgentEvent) => void;
  // Takes a `control_request`: Claude asks something, and waits for the answer.
  readonly asked: (message: Message) => void;
  // Takes a `control_cancel_request`.
  readonly dropped: (message: Message) => void;
  // Does nothing for a question that is no longer open.
  readonly answer: (questionId: string, answer: PermissionAnswer) => void;
}

interface Open {
  readonly request: string;
  readonly input: unknown;
}

const permission = (input: unknown, answer: PermissionAnswer): object =>
  answer.allow
    ? { behavior: 'allow', updatedInput: input }
    : { behavior: 'deny', message: answer.reason };

const answerWith = (response: object): object => ({ type: 'control_response', response });

export const claudeQuestions = (
  write: (message: object) => void,
  emit: (event: AgentEvent) => void,
  // The tools and the hooks of Flux, that it may ask for as well.
  start: Pick<AgentStart, 'tools' | 'afterCompact' | 'atEnd'> = {},
  log: (text: string) => void = () => {},
): ClaudeQuestions => {
  // By the id of the tool call, as that is what the person sees the question at.
  const open = new Map<string, Open>();
  // The tool calls of subagents that are under way.
  const ofSubagents = new Set<unknown>();
  const server = toolServer(write, start.tools, (call) => ofSubagents.has(call));
  const hooks = claudeHooks({ write, log, start });
  return {
    hooks: hooks.events,
    seen: (event) => {
      if (event.kind === 'tool-started' && event.within !== undefined) ofSubagents.add(event.id);
      if (event.kind === 'tool-ended') ofSubagents.delete(event.id);
    },
    asked: (message) => {
      const request = message['request_id'];
      if (typeof request !== 'string') return;
      if (server.asked(message) || hooks.asked(message)) return;
      const { subtype, tool_name: tool, input, tool_use_id: call } = record(message['request']);
      if (subtype !== 'can_use_tool' || typeof tool !== 'string') {
        // Left without an answer, Claude would wait for ever.
        write(answerWith({ subtype: 'error', request_id: request, error: 'not supported' }));
        return;
      }
      const id = typeof call === 'string' && !open.has(call) ? call : request;
      open.set(id, { request, input });
      emit({ kind: 'permission-asked', id, tool, input });
    },
    dropped: (message) => {
      hooks.dropped(message);
      for (const [id, { request }] of open) if (request === message['request_id']) open.delete(id);
    },
    answer: (questionId, answer) => {
      const question = open.get(questionId);
      if (!question) return;
      open.delete(questionId);
      const response = permission(question.input, answer);
      write(answerWith({ subtype: 'success', request_id: question.request, response }));
    },
  };
};
