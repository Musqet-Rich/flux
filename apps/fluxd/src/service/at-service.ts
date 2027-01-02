import type { ServiceManager } from './service-manager.ts';

// What the commands for the service have to do with.
export interface AtService {
  readonly env: NodeJS.ProcessEnv;
  readonly home: string;
  readonly print: (text: string) => void;
  readonly warn: (sentence: string) => void;
  // Or systemd on Linux, which is asked for the same.
  readonly launchd: ServiceManager;
}
