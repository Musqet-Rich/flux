import { expect, test } from 'vitest';

import type { AgentTools } from '../agent.ts';
import { piQuestions } from './pi-questions.ts';

const tools: AgentTools = {
  list: [],
  call: (name, input) => Promise.resolve({ text: JSON.stringify({ name, input }), failed: false }),
};
const placeholder = JSON.stringify({ tool: 'flux_open', input: { title: 'plum' } });
const fluxs = { id: '1', method: 'input', title: 'flux', placeholder };

const answerTo = async (message: object, has?: AgentTools): Promise<object[]> => {
  const written: object[] = [];
  await piQuestions((line) => void written.push(line), has)({ ...message });
  return written;
};

test('a tool of Flux gets its answer', async () => {
  const text = '{"name":"flux_open","input":{"title":"plum"}}';
  expect(await answerTo(fluxs, tools)).toEqual([
    { type: 'extension_ui_response', id: '1', value: JSON.stringify({ text, failed: false }) },
  ]);
});

test.each([
  ['a question of another extension', { ...fluxs, title: 'Name' }, tools],
  ['one that is no call', { ...fluxs, placeholder: 'flux' }, tools],
  ['a tool in a session without any', fluxs, undefined],
  ['something to confirm', { id: '1', method: 'confirm', title: 'flux' }, tools],
])('%s is closed at once', async (_, message, has) => {
  expect(await answerTo(message, has)).toEqual([
    { type: 'extension_ui_response', id: '1', cancelled: true },
  ]);
});

test('what only shows something has no answer', async () => {
  expect(await answerTo({ id: '1', method: 'notify', message: 'hello' }, tools)).toEqual([]);
  expect(await answerTo({ method: 'input' }, tools)).toEqual([]);
});
