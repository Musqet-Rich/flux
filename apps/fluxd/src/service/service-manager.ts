import type { ServiceFileRead, ServiceSettings } from './service-file.ts';

export interface ServiceState {
  // As the system says it, such as `running`.
  readonly state?: string;
  readonly pid?: number;
  // The file that it came from.
  readonly path?: string;
  // How it ended the last time.
  readonly lastExit?: string;
}

// What keeps the service running: launchd on a Mac, systemd on Linux. Each has one service of fluxd's for
// each user.
export interface ServiceManager {
  readonly name: 'launchd' | 'systemd';
  // The service as its own commands take it.
  readonly service: string;
  // What a person types to end it without fluxd. Its file stays.
  readonly toEnd: string;
  // The file by which it knows the service.
  readonly file: {
    readonly pathIn: (home: string) => string;
    readonly write: (settings: ServiceSettings) => string;
    // Nothing if no fluxd wrote it.
    readonly read: (text: string) => ServiceFileRead | undefined;
  };
  // Nothing if the service is not there, or only as a file.
  readonly state: () => ServiceState | undefined;
  // Rejects if it does not take the service, also after some tries.
  readonly start: (file: string) => Promise<void>;
  // Resolves once its fluxd has ended and nothing starts it again.
  readonly stop: () => Promise<void>;
  // Once its file is gone.
  readonly forget?: (file: string) => void;
  // A sentence on when it starts.
  readonly starts: () => string;
  // What keeps it from running at all times, and what to type for that.
  readonly worry?: () => string | undefined;
  // What stays of it after a removal, as fluxd cannot tell whether something else needs it.
  readonly stays?: () => string | undefined;
}
