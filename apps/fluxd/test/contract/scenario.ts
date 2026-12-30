import type { AgentStart } from '../../src/agent/agent.ts';
import type { Running } from '../running-agent.ts';
import type { Answer, Said } from './pretend-server.ts';

export interface Scenario {
  readonly name: string;
  readonly permission?: AgentStart['permission'];
  readonly model?: string;
  // The setting its made-up sign-in is in.
  readonly signsInBy?: string;
  // The settings of the person, all made up, in the folder of the account.
  readonly settings?: object;
  readonly tools?: AgentStart['tools'];
  readonly afterCompact?: AgentStart['afterCompact'];
  readonly atEnd?: AgentStart['atEnd'];
  // What the repo has that it works in, by name.
  readonly files?: Readonly<Record<string, string>>;
  // Programs that are found before those of the box, by name: each a script of the shell.
  readonly programs?: Readonly<Record<string, string>>;
  readonly answerTo: (said: Said) => Answer;
  readonly run: (running: Running) => Promise<unknown>;
  // Goes on after that with the session resumed, in another process and another folder.
  readonly resumed?: (running: Running) => Promise<unknown>;
  readonly expected: readonly string[];
  // The messages its history has to show as read.
  readonly read: readonly string[];
}
