import type { HarnessKind } from '@flux/protocol';
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { createMcpConfig } from './create-mcp-config.ts';
import type { SupervisorPoolOptions } from './create-supervisor-pool.ts';
import { detectAgents } from './detect-agents.ts';
import { manualFile } from './help/manual-file.ts';
import { createOpencodeConfig } from './opencode/create-opencode-config.ts';
import { piExtensionPath } from './pi/pi-extension-path.ts';
import { agentHookSettings, startSettings } from './agent-hook-settings.ts';

// Everything about the harness binaries (not their config files, that is create-harness-config.ts) the daemon resolves once at start: which ones exist, and
// the spawn-time options the supervisor pool needs for each (ADR 0007, ADR 0008, ADR 0016).

export interface AgentCommandsInput {
  dataDir: string;
  controlSocket: string;
  // The agent's config directory (create-daemon.ts `claudeDir`), where its transcripts are.
  claudeDir: string;
  claudeCommand?: string;
  piCommand?: string;
  piProvider?: string;
  piModel?: string;
  opencodeCommand?: string;
  // The chain gate's test override (chain-gate.ts), for the report gate's Stop hook.
  chainGate?: boolean;
}

export interface AgentCommands {
  agents: HarnessKind[];
  pool: Pick<
    SupervisorPoolOptions,
    | 'claudeCommand'
    | 'claudeDir'
    | 'pi'
    | 'opencode'
    | 'mcpConfig'
    | 'hookSettings'
    | 'settingsDir'
    | 'env'
    | 'manual'
    | 'chainGate'
  >;
  // Drops what the agent kept for a session once it is archived: pi's session file (Claude's
  // transcript stays; ADR 0007 reads it as a source).
  forget: (session: string) => void;
  // Writes the manual the pool's `manual` names (help/manual-file.ts) and clears the settings
  // files a killed daemon left (claude/start-settings.ts); the daemon calls it at each start,
  // under its lock, before any agent spawns.
  prepare: () => void;
}

// pi names session files `<timestamp>_<id>.jsonl` under one directory per cwd; the Flux session
// id is the id (spawn-pi.ts), so a walk for that suffix is the whole lookup.
const forgetPiSession = (sessionDir: string, session: string): void => {
  const suffix = `_${session}.jsonl`;
  let entries: { name: string; parentPath: string; isFile: () => boolean }[];
  try {
    entries = readdirSync(sessionDir, { recursive: true, withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isFile() && entry.name.endsWith(suffix)) {
      rmSync(join(entry.parentPath, entry.name), { force: true });
    }
  }
};

export const createAgentCommands = (input: AgentCommandsInput): AgentCommands => ({
  agents: detectAgents({
    claude: input.claudeCommand ?? 'claude',
    pi: input.piCommand ?? 'pi',
    opencode: input.opencodeCommand ?? 'opencode',
  }),
  forget: (session) => {
    forgetPiSession(join(input.dataDir, 'pi-sessions'), session);
  },
  prepare: () => {
    startSettings.clear(startSettings.folder(input.dataDir));
    manualFile.write(input.dataDir);
  },
  pool: {
    ...(input.claudeCommand === undefined ? {} : { claudeCommand: input.claudeCommand }),
    claudeDir: input.claudeDir,
    mcpConfig: createMcpConfig({ dataDir: input.dataDir, controlSocket: input.controlSocket }),
    settingsDir: startSettings.folder(input.dataDir),
    hookSettings: agentHookSettings(input.controlSocket, input.chainGate),
    manual: manualFile.path(input.dataDir),
    ...(input.chainGate === undefined ? {} : { chainGate: input.chainGate }),
    pi: {
      sessionDir: join(input.dataDir, 'pi-sessions'),
      extension: piExtensionPath(),
      ...(input.piCommand === undefined ? {} : { command: input.piCommand }),
      ...(input.piProvider === undefined ? {} : { provider: input.piProvider }),
      ...(input.piModel === undefined ? {} : { model: input.piModel }),
    },
    opencode: {
      config: createOpencodeConfig({ dataDir: input.dataDir, controlSocket: input.controlSocket }),
      ...(input.opencodeCommand === undefined ? {} : { command: input.opencodeCommand }),
    },
    // The pi extension reads these; Claude's MCP server gets the same pair from .mcp.json.
    env: (session) => ({
      ...process.env,
      FLUX_CONTROL_SOCKET: input.controlSocket,
      FLUX_SESSION: session,
    }),
  },
});
