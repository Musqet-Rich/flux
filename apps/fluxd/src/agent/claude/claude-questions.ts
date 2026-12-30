import type { AgentEvent, AgentTools, PermissionAnswer } from '../agent.ts';
import { record } from './record.ts';
import { toolServer } from './tool-server.ts';

type Message = Readonly<Record<string, unknown>>;

export interface ClaudeQuestions {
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

export const claudeQuestions = (
  write: (message: object) => void,
  emit: (event: AgentEvent) => void,
  // Those of Flux, that it may ask for as well.
  tools?: AgentTools,
): ClaudeQuestions => {
  // By the id of the tool call, as that is what the person sees the question at.
  const open = new Map<string, Open>();
  const server = toolServer(write, tools);
  const respond = (response: object): void => {
    write({ type: 'control_response', response });
  };
  return {
    asked: (message) => {
      const request = message['request_id'];
      if (typeof request !== 'string' || server.asked(message)) return;
      const { subtype, tool_name: tool, input, tool_use_id: call } = record(message['request']);
      if (subtype !== 'can_use_tool' || typeof tool !== 'string') {
        // Left without an answer, Claude would wait for ever.
        respond({ subtype: 'error', request_id: request, error: 'not supported' });
        return;
      }
      const id = typeof call === 'string' && !open.has(call) ? call : request;
      open.set(id, { request, input });
      emit({ kind: 'permission-asked', id, tool, input });
    },
    dropped: (message) => {
      for (const [id, { request }] of open) if (request === message['request_id']) open.delete(id);
    },
    answer: (questionId, answer) => {
      const question = open.get(questionId);
      if (!question) return;
      open.delete(questionId);
      respond({
        subtype: 'success',
        request_id: question.request,
        response: answer.allow
          ? { behavior: 'allow', updatedInput: question.input }
          : { behavior: 'deny', message: answer.reason },
      });
    },
  };
};
