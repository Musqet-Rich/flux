import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

interface Part {
  text?: string;
  // Of what a tool said.
  content?: readonly { text: string }[];
}
interface Row {
  message: { content: string | readonly Part[] };
}

export interface ScriptedHistory {
  isThere: () => boolean;
  remember: (message: object) => void;
  // The text of each message that it has read.
  read: () => string[];
  // What each tool has said.
  answers: () => string[];
}

const folder = join(process.env['HOME'] ?? '', '.claude', 'projects', 'made-up');

// What the scripted agent has read and heard, as the real one keeps it. fluxd looks here for what need
// not be given again, and the test for what was read twice. An agent that is started again knows
// nothing else.
export const scriptedHistory = (session: string | undefined): ScriptedHistory => {
  const file = join(folder, `${session}.jsonl`);
  const contents = (): Row['message']['content'][] =>
    (existsSync(file) ? readFileSync(file, 'utf8') : '')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => (JSON.parse(line) as Row).message.content);
  return {
    isThere: () => existsSync(file),
    remember: (message) => {
      mkdirSync(folder, { recursive: true });
      const row = { type: 'user', cwd: process.cwd(), ...message };
      appendFileSync(file, `${JSON.stringify(row)}\n`);
    },
    read: () =>
      contents().flatMap((content) =>
        typeof content === 'string' ? content : (content[0]?.text ?? []),
      ),
    answers: () =>
      contents().flatMap((content) =>
        typeof content === 'string'
          ? []
          : content.flatMap((part) => (part.content ?? []).map(({ text }) => text)),
      ),
  };
};
