import { appendedPrompt } from './appended-prompt.ts';
import type { SessionRecord } from './create-session-store.ts';
import type { SpawnOptions, SupervisorPoolOptions } from './create-supervisor-pool.ts';
import { hasManager } from './tree/has-manager.ts';

// What a spawn reads from the stores (for-agent.ts), afresh at each spawn, respawn and resume
// rather than from the pool's snapshot: the text appended after the Flux prompt, and which Flux
// tools it gets (flux_ask by the ask-tool switch and `chain`, flux_report by its place in the
// tree, ADR 0063 § 4), with the pi environment that carries both to the extension.

// The text after the Flux prompt (appended-prompt.ts).
const appended = (options: SpawnOptions, record: SessionRecord): string | undefined =>
  appendedPrompt(options.sessions, record, options.settings?.get().sharedFolder);

// Whether the session is a `chain` manager now: it gets no flux_ask (ADR 0042 § 3).
const isChain = (options: SupervisorPoolOptions, session: string): boolean =>
  options.sessions.get(session).chain === true;

// Whether this spawn gets flux_ask: the operator's ask-tool switch on and not a `chain` manager,
// decided afresh at each spawn, respawn and resume (create-ask-tool-spawns.ts). The same answer
// gates the tool and picks the prompt's decision line (flux-prompt.ts), so the two always agree.
const hasAsk = (options: SpawnOptions, session: string): boolean =>
  options.askTool.spawned(session, isChain(options, session));

// Whether the session has a manager now (tree/has-manager.ts): it gets flux_report (ADR 0063
// § 4), decided afresh at each spawn, respawn and resume, so a move in or out of the tree lands at
// the next one.
const isManaged = (options: SupervisorPoolOptions, session: string): boolean =>
  hasManager(options.sessions, session);

// The pi extension registers flux_ask unless `FLUX_ASK_TOOL` is `off`, and flux_report only when
// `FLUX_REPORT_TOOL` is `on`. The daemon's own environment never decides either: inherited values
// are dropped, and each is set only when this spawn needs it.
const piEnv = (
  options: SupervisorPoolOptions,
  session: string,
  ask: boolean,
): NodeJS.ProcessEnv => {
  const {
    FLUX_ASK_TOOL: _ask,
    FLUX_REPORT_TOOL: _report,
    ...base
  } = options.env?.(session) ?? process.env;
  return {
    ...base,
    ...(ask ? {} : { FLUX_ASK_TOOL: 'off' }),
    ...(isManaged(options, session) ? { FLUX_REPORT_TOOL: 'on' } : {}),
  };
};

export const spawnInputs: {
  appended: typeof appended;
  isChain: typeof isChain;
  hasAsk: typeof hasAsk;
  isManaged: typeof isManaged;
  piEnv: typeof piEnv;
} = { appended, isChain, hasAsk, isManaged, piEnv };
