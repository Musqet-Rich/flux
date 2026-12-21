import { appendedPrompt } from './appended-prompt.ts';
import type { SessionRecord } from './create-session-store.ts';
import type { SpawnOptions, SupervisorPoolOptions } from './create-supervisor-pool.ts';
import { hasManager } from './tree/has-manager.ts';

// What a spawn reads from the stores (for-agent.ts), afresh at each spawn, respawn and resume
// rather than from the pool's snapshot: the text appended after the Flux prompt, and whether it
// gets flux_report (by its place in the tree, ADR 0063 § 4), with the pi environment that carries
// it to the extension.

// The text after the Flux prompt (appended-prompt.ts).
const appended = (options: SpawnOptions, record: SessionRecord): string | undefined =>
  appendedPrompt(options.sessions, record, {
    sharedFolder: options.settings?.get().sharedFolder,
    manual: options.manual,
    chainGate: options.chainGate,
  });

// Whether the session has a manager now (tree/has-manager.ts): it gets flux_report (ADR 0063
// § 4), decided afresh at each spawn, respawn and resume, so a move in or out of the tree lands at
// the next one.
const isManaged = (options: SupervisorPoolOptions, session: string): boolean =>
  hasManager(options.sessions, session);

// The pi extension registers flux_report only when `FLUX_REPORT_TOOL` is `on`. The daemon's own
// environment never decides it: an inherited value is dropped, and it is set only when this spawn
// needs it.
const piEnv = (options: SupervisorPoolOptions, session: string): NodeJS.ProcessEnv => {
  const { FLUX_REPORT_TOOL: _report, ...base } = options.env?.(session) ?? process.env;
  return {
    ...base,
    ...(isManaged(options, session) ? { FLUX_REPORT_TOOL: 'on' } : {}),
  };
};

export const spawnInputs: {
  appended: typeof appended;
  isManaged: typeof isManaged;
  piEnv: typeof piEnv;
} = { appended, isManaged, piEnv };
