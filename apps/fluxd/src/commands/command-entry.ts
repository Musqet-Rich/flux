import type { KnownEntry } from '@flux/protocol';

export type CommandEntry = Extract<KnownEntry, { kind: 'command' }>;
