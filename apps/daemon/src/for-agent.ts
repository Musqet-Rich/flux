import { claudeAdapter } from './claude/claude-adapter.ts';
import type { AgentProcess } from './claude/spawn-claude.ts';
import { spawnClaude } from './claude/spawn-claude.ts';
import type { SessionRecord } from './create-session-store.ts';
import type { AgentAdapter, SpawnRequest } from './create-session-supervisor.ts';
import type {
  OpencodeOptions,
  PiOptions,
  SpawnOptions,
  SupervisorPoolOptions,
} from './create-supervisor-pool.ts';
import { opencodeAdapter } from './opencode/opencode-adapter.ts';
import { spawnOpencode } from './opencode/spawn-opencode.ts';
import { piAdapter } from './pi/pi-adapter.ts';
import { spawnPi } from './pi/spawn-pi.ts';
import { spawnInputs } from './spawn-inputs.ts';

// The session's harness picks its adapter pair and the flags a spawn compiles from the record
// (ADR 0007 claude, ADR 0016 pi, ADR 0027 opencode). Split out of create-supervisor-pool.ts so
// that file stays within its dependency budget; the pool calls `forAgent` and wires the result
// into the supervisor. The effort is the request's, not the record's: the record here is the
// snapshot the pool made the supervisor from, and an effort the operator sets in-band (ADR 0031)
// lands in the store after it, so the supervisor carries the current one on each request.

type Spawn = (request: SpawnRequest) => AgentProcess;

// Whether the spawn's prompt carries the "reply is the status" line is recorded for a later
// adoption (#226), for as long as the agent runs: the record goes when it exits or the spawn throws.
const tracked =
  (options: SpawnOptions, spawn: Spawn): Spawn =>
  (request) => {
    const exited = options.replySpawns.spawned(options.sessions, request.session);
    try {
      const agent = spawn(request);
      agent.onExit(exited);
      return agent;
    } catch (error) {
      exited();
      throw error;
    }
  };

const closing = (options: SupervisorPoolOptions, session: string) => ({
  ...(options.closeGraceMs === undefined ? {} : { graceMs: options.closeGraceMs }),
  log: (stage: string, interrupt: boolean): void => {
    const what = interrupt ? 'interrupting agent' : 'closing agent';
    console.error(`flux daemon: session ${session}: ${what}, ${stage}`);
  },
});

const claudeSpawn =
  (options: SpawnOptions, record: SessionRecord) =>
  (request: SpawnRequest): AgentProcess => {
    const role = spawnInputs.appended(options, record);
    const settings = options.hookSettings?.(options.sessions, request.session);
    options.claudeAccount?.(request.session);
    const managed = spawnInputs.isManaged(options, request.session);
    return spawnClaude({
      cwd: request.cwd,
      ...(request.resume === undefined ? {} : { resume: request.resume }),
      ...(options.claudeCommand === undefined ? {} : { command: options.claudeCommand }),
      ...(options.mcpConfig === undefined
        ? {}
        : {
            mcpConfig: options.mcpConfig(request.session, record.manager === true, managed),
          }),
      ...(record.model === undefined ? {} : { model: record.model }),
      ...(request.effort === undefined ? {} : { effort: request.effort }),
      ...(role === undefined ? {} : { role }),
      managed,
      ...(record.tools === undefined ? {} : { tools: record.tools }),
      ...(settings === undefined ? {} : { settings }),
      ...(options.settingsDir === undefined ? {} : { settingsDir: options.settingsDir }),
      // `FLUX_SESSION` marks every process the agent starts (ADR 0063 § 14.1), as pi's and
      // opencode's already were. The control socket stays in `.mcp.json` only: the shells need
      // no way to reach it.
      ...(options.env === undefined ? {} : { env: claudeEnv(options.env(request.session)) }),
      close: closing(options, request.session),
    });
  };

const claudeEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const { FLUX_CONTROL_SOCKET: _socket, ...rest } = env;
  return rest;
};

// The per-session model overrides pi's env default (`pi.model`); effort maps to `--thinking`.
// With neither set, pi keeps today's behaviour (its `FLUX_PI_MODEL` default and own settings).
const piSpawn =
  (options: SpawnOptions, pi: PiOptions, record: SessionRecord) =>
  (request: SpawnRequest): AgentProcess => {
    const model = record.model ?? pi.model;
    const role = spawnInputs.appended(options, record);
    const env = spawnInputs.piEnv(options, request.session);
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
      managed: spawnInputs.isManaged(options, request.session),
      env,
      close: closing(options, request.session),
    });
  };

// opencode is process-per-turn (ADR 0027 § 3): the wrapper spawns a fresh `run` per turn and
// stays alive across turns. `OPENCODE_CONFIG` carries the tools floor + role (§ 4/§ 5) into every
// run, written under the data dir so the worktree's git state stays clean. `resume` is the stored
// opencode session id (`ses_…`); the model/effort map to `--model`/`--variant`.
const opencodeSpawn =
  (options: SpawnOptions, opencode: OpencodeOptions, record: SessionRecord) =>
  (request: SpawnRequest): AgentProcess => {
    const base = options.env === undefined ? process.env : options.env(request.session);
    const managed = spawnInputs.isManaged(options, request.session);
    const config = opencode.config(request.session, spawnInputs.appended(options, record), managed);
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
  options: SpawnOptions,
  record: SessionRecord,
): { spawn: Spawn; adapter: AgentAdapter } => {
  if (record.harness === 'pi' && options.pi !== undefined) {
    const spawn = tracked(options, piSpawn(options, options.pi, record));
    return { spawn, adapter: piAdapter(record.worktree) };
  }
  if (record.harness === 'opencode' && options.opencode !== undefined) {
    return {
      spawn: tracked(options, opencodeSpawn(options, options.opencode, record)),
      adapter: opencodeAdapter(record.worktree),
    };
  }
  return {
    spawn: tracked(options, claudeSpawn(options, record)),
    adapter: claudeAdapter(record.worktree, { configDir: options.claudeDir }),
  };
};
