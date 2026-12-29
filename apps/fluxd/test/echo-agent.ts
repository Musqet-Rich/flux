import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import { say } from './running-agent.ts';

// Answers each message with its own words.
export const echoAgent = scriptedAgent((messages) =>
  messages.map(({ text }) => say(`re: ${text}`)),
);
