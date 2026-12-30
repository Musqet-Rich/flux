import { A, B } from './message-ids.ts';
import type { Scenario } from './scenario.ts';
import { scenarioParts } from './scenario-parts.ts';

const { opened, spent, oneTurn } = scenarioParts;
const name = 'mcp__flux__flux_try';
// A server of the repo's that is called like that of Flux. Were it taken, there would be no tool.
const servers = { flux: { command: 'false' } };

// A tool of Flux is offered with all others, without a look for it first, and nobody is asked
// whether it may be used. A session that goes on in another folder has its history and the tool.
export const toolScenario: Scenario = {
  name: 'flux-tool',
  files: { '.mcp.json': JSON.stringify({ mcpServers: servers }) },
  tools: {
    list: [
      {
        name: 'flux_try',
        about: 'Made up.',
        input: { type: 'object', properties: { word: { type: 'string' } }, required: ['word'] },
      },
    ],
    call: (tool, input) =>
      Promise.resolve({ text: `${tool} ${JSON.stringify(input)}`, failed: false }),
  },
  answerTo: ({ marks, result, tools }) => {
    if (result) return { say: 'done' };
    if (marks.includes('one')) return { tool: name, input: { word: 'made up' } };
    return { say: tools.includes(name) ? 'it is there' : 'it is not there' };
  },
  run: oneTurn,
  resumed: async ({ session, next }) => {
    session.send({ id: B, text: 'MARK-two' });
    await next('turn-ended');
    return session.send({ id: A, text: '' });
  },
  expected: [
    ...opened,
    `tool-started ${name}`,
    'tool-ended: flux_try {"word":"made up"}',
    'text: done',
    `finished [a] ${spent(2)} files=0`,
    'b waiting',
    'turn-opened message',
    'b read',
    'model sonnet',
    'text: it is there',
    `finished [b] ${spent(1)} files=0`,
    'gave "repeat"',
  ],
  read: [A, B],
};
