import type { FromElsewhere } from '../update/find-release.ts';

// Only a test gives `source`, `limits` and other `keys`, by an entry of its own.
export interface ToInstallFluxd extends FromElsewhere {
  readonly keys: readonly string[];
  readonly args: readonly string[];
  readonly env: NodeJS.ProcessEnv;
  readonly home: string;
  readonly platform: NodeJS.Platform;
  // None where a system has no such thing.
  readonly uid: number | undefined;
  // The one that this installer belongs to, and the only one it installs.
  readonly version: string;
  // The folder that the script made for this and takes away afterwards.
  readonly temp: string;
  readonly launchctl: string;
  readonly print: (line: string) => void;
}
