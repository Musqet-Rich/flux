import { expect, test } from 'vitest';

import type { AgentEvent } from '../agent.ts';
import { type ClaudeQuestions, claudeQuestions } from './claude-questions.ts';

const ask = { subtype: 'can_use_tool', tool_name: 'Bash', input: {}, tool_use_id: 'call' };

const asking = (): {
  readonly questions: ClaudeQuestions;
  readonly wrote: readonly object[];
  readonly events: readonly AgentEvent[];
} => {
  const wrote: object[] = [];
  const events: AgentEvent[] = [];
  const questions = claudeQuestions(
    (message) => {
      wrote.push(message);
    },
    (event) => {
      events.push(event);
    },
  );
  return { questions, wrote, events };
};

test('two questions about one call each have an id and an answer of their own', () => {
  const { questions, wrote, events } = asking();
  questions.asked({ request_id: 'r1', request: ask });
  questions.asked({ request_id: 'r2', request: ask });
  expect(events).toMatchObject([{ id: 'call' }, { id: 'r2' }]);
  questions.answer('call', { allow: true });
  questions.answer('r2', { allow: true });
  expect(wrote).toMatchObject([
    { response: { request_id: 'r1' } },
    { response: { request_id: 'r2' } },
  ]);
});

test('only a request to use a tool is put to the person', () => {
  const { questions, wrote, events } = asking();
  questions.asked({ request_id: 'r', request: { ...ask, subtype: 'new_thing' } });
  expect(wrote).toMatchObject([{ response: { subtype: 'error', request_id: 'r' } }]);
  // Without an id there is nothing to answer to.
  questions.asked({ request: ask });
  expect(wrote).toHaveLength(1);
  expect(events).toEqual([]);
});
