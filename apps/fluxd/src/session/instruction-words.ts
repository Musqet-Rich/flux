import type { LogStore } from '../log/log-store.ts';
import { settingOf } from './setting-of.ts';
import type { Standing } from './standing-words.ts';

const given = (text: string): string =>
  `This is from Flux. These are the instructions that the operator, the person you work for, has for all agents. They hold from now on, in place of any that Flux gave you before.\n\n<instructions>\n${text}\n</instructions>`;
const gone =
  'This is from Flux. The operator has taken back the instructions for all agents that Flux gave you before. They do not hold any more.';

// What the agent and the chat are told of the instructions for all agents (4-session-life, 3.8).
export const instructionWords = (log: LogStore): Standing => {
  const text = settingOf(log, { sort: 'instructions' });
  return {
    name: 'instructions',
    text,
    words: text === null ? gone : given(text),
    note:
      text === null
        ? 'The agent was told that your instructions for all agents do not hold any more.'
        : 'The agent was given your instructions for all agents.',
  };
};
