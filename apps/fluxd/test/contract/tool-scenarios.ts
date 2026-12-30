import { A, B, C } from './message-ids.ts';
import type { Scenario } from './scenario.ts';
import { scenarioParts } from './scenario-parts.ts';

const { shell, opened, spent, oneTurn } = scenarioParts;
const name = 'mcp__flux__flux_try';
// A server of the repo's that is called like that of Flux. Were it taken, there would be no tool.
const servers = { flux: { command: 'false' } };

const list = [
  {
    name: 'flux_try',
    about: 'Made up.',
    input: { type: 'object', properties: { word: { type: 'string' } }, required: ['word'] },
  },
];

// A tool of Flux is offered with all others, without a look for it first, and nobody is asked
// whether it may be used. A session that goes on in another folder has its history and the tool.
const byItself: Scenario = {
  name: 'flux-tool',
  files: { '.mcp.json': JSON.stringify({ mcpServers: servers }) },
  tools: {
    list,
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

// The call that comes in says by its id alone who made it, and that was seen before it.
const bySubagent: Scenario = {
  name: 'flux-tool-below',
  tools: {
    list,
    call: (_, _input, isSubagent) =>
      Promise.resolve({ text: `MARK-${isSubagent === true ? 'below' : 'main'}`, failed: false }),
  },
  answerTo: ({ marks, result }) => {
    if (marks.includes('inner')) return { tool: name, input: { word: 'made up' } };
    if (marks.includes('below')) return { say: 'from below' };
    if (marks.includes('main')) return { say: 'done' };
    const input = {
      description: 'made up',
      prompt: 'MARK-inner',
      subagent_type: 'general-purpose',
      run_in_background: false,
    };
    return result ? { tool: name, input: { word: 'made up' } } : { tool: 'Agent', input };
  },
  run: oneTurn,
  expected: [
    ...opened,
    'tool-started Agent',
    `within tool-started ${name}`,
    'within tool-ended: MARK-below',
    'tool-ended:   <tools-used-before-summary>mcp__flux__flux_try</tools-used-before-summary>',
    `tool-started ${name}`,
    'tool-ended: MARK-main',
    'text: done',
    `finished [a] ${spent(5)} files=0`,
  ],
  read: [A],
};

const newName = 'mcp__flux__flux_new';
let hasNew = false;

// Told that its tools are others now, right before a message, it has the new one in the first request of
// that turn. One that is no longer in the list it keeps, so nothing may rely on its being gone.
const toolsChanged: Scenario = {
  name: 'tools-changed',
  tools: {
    get list() {
      const [first] = list;
      return first && hasNew ? [first, { ...first, name: 'flux_new' }] : list;
    },
    call: (tool) => Promise.resolve({ text: `did ${tool}`, failed: false }),
  },
  answerTo: ({ marks, result, tools }) => {
    if (result) return { say: 'done' };
    if (!tools.includes(newName)) return { say: `not there at ${marks.join(' ')}` };
    return { tool: newName, input: { word: 'made up' } };
  },
  run: async (running) => {
    hasNew = false;
    await oneTurn(running);
    hasNew = true;
    void running.session.toolsChanged?.();
    running.session.send({ id: B, text: 'MARK-two' });
    await running.next('turn-ended');
  },
  expected: [
    ...opened,
    'text: not there at one',
    `finished [a] ${spent(1)} files=0`,
    'b waiting',
    'turn-opened message',
    'b read',
    `tool-started ${newName}`,
    'tool-ended: did flux_new',
    'text: done',
    `finished [b] ${spent(2)} files=0`,
  ],
  read: [A, B],
};

// Of a pull request that it opened it tells by itself, with the address. It does so too of one that it
// only wrote to, which Flux has to leave out. `gh` is made up.
const publishing: Scenario = {
  name: 'published',
  programs: { gh: 'echo https://github.com/team/web/pull/12' },
  answerTo: ({ marks, result }) => {
    if (result) return { say: 'done' };
    if (marks.includes('one')) return shell('gh pr create --title made --body up');
    return shell(marks.includes('two') ? 'gh pr comment 12 --body made' : 'gh pr reopen 12');
  },
  run: async (running) => {
    await oneTurn(running);
    running.session.send({ id: B, text: 'MARK-two' });
    await running.next('turn-ended');
    running.session.send({ id: C, text: 'MARK-three' });
    await running.next('turn-ended');
  },
  expected: [
    ...opened,
    'tool-started Bash',
    'published https://github.com/team/web/pull/12',
    'tool-ended: https://github.com/team/web/pull/12',
    'text: done',
    `finished [a] ${spent(2)} files=0`,
    'b waiting',
    'turn-opened message',
    'b read',
    'tool-started Bash',
    'tool-ended: https://github.com/team/web/pull/12',
    'text: done',
    `finished [b] ${spent(2)} files=0`,
    'c waiting',
    'turn-opened message',
    'c read',
    'tool-started Bash',
    'published again https://github.com/team/web/pull/12',
    'tool-ended: https://github.com/team/web/pull/12',
    'text: done',
    `finished [c] ${spent(2)} files=0`,
  ],
  read: [A, B, C],
};

export const toolScenarios: readonly Scenario[] = [byItself, bySubagent, toolsChanged, publishing];
