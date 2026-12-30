import type { AgentStart } from '../../src/agent/agent.ts';
import type { Running } from '../running-agent.ts';

export interface PiScenario {
  readonly name: string;
  // Asks the model on this computer. Those that do run one after the other.
  readonly asksModel: boolean;
  readonly start?: Partial<Pick<AgentStart, 'model' | 'effort' | 'tools'>>;
  // The settings of the person in Pi, all made up. `null` for `models`: none is set up.
  readonly settings?: object;
  readonly models?: object | null;
  // Other files in the folder of Pi's settings, and in the one that it works in, by path.
  readonly set?: Readonly<Record<string, string>>;
  readonly files?: Readonly<Record<string, string>>;
  // `kill`: Pi is gone at once, as with a crash of the box.
  readonly run: (running: Running, kill: () => void) => Promise<unknown>;
  // Goes on after that with the session resumed, in another process and another folder.
  readonly resumed?: (running: Running) => Promise<unknown>;
  readonly expected: readonly string[];
  // The messages its history has to show as read.
  readonly read: readonly string[];
}
