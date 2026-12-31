import type { Launchd } from './launchd.ts';

// What the commands for the service have to do with.
export interface AtService {
  readonly env: NodeJS.ProcessEnv;
  readonly home: string;
  readonly print: (text: string) => void;
  readonly warn: (sentence: string) => void;
  readonly launchd: Launchd;
}
