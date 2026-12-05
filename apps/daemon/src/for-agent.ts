import { claudeAdapter } from './claude/claude-adapter.ts';
import { chainPrompt } from './chain-floor/chain-prompt.ts';
import type { AgentProcess } from './claude/spawn-claude.ts';
import { spawnClaude } from './claude/spawn-claude.ts';
import type { SessionRecord } from './create-session-store.ts';
import type { AgentAdapter, SpawnRequest } from './create-session-supervisor.ts';
import type {
  OpencodeOptions,
  PiOptions,
  SupervisorPoolOptions,
} from './create-supervisor-pool.ts';
import { opencodeAdapter } from './opencode/opencode-adapter.ts';
import { spawnOpencode } from './opencode/spawn-opencode.ts';
import { piAdapter } from './pi/pi-adapter.ts';
import { spawnPi } from './pi/spawn-pi.ts';

// The session's harness picks its adapter pair and the flags a spawn compiles from the record
// (ADR 0007 claude, ADR 0016 pi, ADR 0027 opencode). Split out of create-supervisor-pool.ts so
// that file stays within its dependency budget; the pool calls `forAgent` and wires the result
// into the supervisor. The effort is the request's, not the record's: the record here is the
// snapshot the pool made the supervisor from, and an effort the operator sets in-band (ADR 0031)
// lands in the store after it, so the supervisor carries the current one on each request.

// The appended text after the Flux prompt: the manager tree's lines (ADR 0042, chain-prompt.ts)
// then the Agent's role. Read from the store at each spawn, not the pool's snapshot, so a session
// re-parented since its supervisor was made spawns with its current place in the tree.
const appended = (options: SupervisorPoolOptions, record: SessionRecord): string | undefined => {
  const parts = [chainPrompt(options.sessions, record.session), record.role];
  const present = parts.filter((p): p is string => p !== undefined);
  return present.length === 0 ? undefined : present.join('\n\n');
};

// Whether the session is a `chain` manager now: it gets no flux_ask (ADR 0042 § 3).
const isChain = (options: SupervisorPoolOptions, session: string): boolean =>
  options.sessions.get(session).chain === true;

const closing = (options: SupervisorPoolOptions, session: string) => ({
  ...(options.closeGraceMs === undefined ? {} : { graceMs: options.closeGraceMs }),
  log: (stage: string): void => {
    console.error(`flux daemon: session ${session}: closing agent, ${stage}`);
  },
});

const claudeSpawn =
  (options: SupervisorPoolOptions, record: SessionRecord) =>
  (request: SpawnRequest): AgentProcess => {
    const role = appended(options, record);
    const settings = options.stopHook?.(options.sessions, request.session);
    options.claudeAccount?.(request.session);
    return spawnClaude({
      cwd: request.cwd,
      ...(request.resume === undefined ? {} : { resume: request.resume }),
      ...(options.claudeCommand === undefined ? {} : { command: options.claudeCommand }),
      ...(options.mcpConfig === undefined
        ? {}
        : {
            mcpConfig: options.mcpConfig(
              request.session,
              record.manager === true,
              isChain(options, request.session),
            ),
          }),
      ...(record.model === undefined ? {} : { model: record.model }),
      ...(request.effort === undefined ? {} : { effort: request.effort }),
      ...(role === undefined ? {} : { role }),
      ...(record.tools === undefined ? {} : { tools: record.tools }),
      ...(settings === undefined ? {} : { settings }),
      close: closing(options, request.session),
    });
  };

// The per-session model overrides pi's env default (`pi.model`); effort maps to `--thinking`.
// With neither set, pi keeps today's behaviour (its `FLUX_PI_MODEL` default and own settings).
const piSpawn =
  (options: SupervisorPoolOptions, pi: PiOptions, record: SessionRecord) =>
  (request: SpawnRequest): AgentProcess => {
    const model = record.model ?? pi.model;
    const role = appended(options, record);
    return spawnPi({
      cwd: request.cwd,
      session: request.session,
      sessionDir: pi.sessionDir,
      ...(pi.command === undefined ? {} : { command: pi.command }),
      ...(pi.extension === undefined ? {} : { extension: pi.extension }),
      ...(pi.provider === undefined ? {} : { provider: pi.provider }),
      ...(model === undefined ? {} : { model }),
      ...(request.effort === undefined ? {} : { thinking: request.effort }),
      ...(role === undefined ? {} : { role }),
      ...(options.env === undefined ? {} : { env: options.env(request.session) }),
      close: closing(options, request.session),
    });
  };

// opencode is process-per-turn (ADR 0027 § 3): the wrapper spawns a fresh `run` per turn and
// stays alive across turns. `OPENCODE_CONFIG` carries the tools floor + role (§ 4/§ 5) into every
// run, written under the data dir so the worktree's git state stays clean. `resume` is the stored
// opencode session id (`ses_…`); the model/effort map to `--model`/`--variant`.
const opencodeSpawn =
  (options: SupervisorPoolOptions, opencode: OpencodeOptions, record: SessionRecord) =>
  (request: SpawnRequest): AgentProcess => {
    const base = options.env === undefined ? process.env : options.env(request.session);
    const config = opencode.config(request.session, appended(options, record));
    return spawnOpencode({
      cwd: request.cwd,
      env: { ...base, OPENCODE_CONFIG: config },
      ...(opencode.command === undefined ? {} : { command: opencode.command }),
      ...(request.resume === undefined ? {} : { resume: request.resume }),
      ...(record.model === undefined ? {} : { model: record.model }),
      ...(request.effort === undefined ? {} : { effort: request.effort }),
      close: closing(options, request.session),
    });
  };

export const forAgent = (
  options: SupervisorPoolOptions,
  record: SessionRecord,
): { spawn: (request: SpawnRequest) => AgentProcess; adapter: AgentAdapter } => {
  if (record.harness === 'pi' && options.pi !== undefined) {
    return { spawn: piSpawn(options, options.pi, record), adapter: piAdapter(record.worktree) };
  }
  if (record.harness === 'opencode' && options.opencode !== undefined) {
    return {
      spawn: opencodeSpawn(options, options.opencode, record),
      adapter: opencodeAdapter(record.worktree),
    };
  }
  return {
    spawn: claudeSpawn(options, record),
    adapter: claudeAdapter(record.worktree, { configDir: options.claudeDir }),
  };
};
