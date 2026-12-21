import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { fluxMcpEntry } from '../flux-mcp-entry.ts';
import { fluxPrompt } from '../flux-prompt.ts';

// Writes the per-session opencode config that injects the Flux tools floor and role (ADR 0027
// § 4/§ 5) and returns its path for `OPENCODE_CONFIG`. Both the config and the instructions file
// live under the flux data dir, never in the session worktree, so opencode's cwd-based discovery
// picks up nothing and `git status`/the Changes view stay clean (the anti-pollution mechanism):
// opencode reads config from `OPENCODE_CONFIG` and the flux prompt from an absolute `instructions`
// path, both proven headlessly with `opencode mcp list`.

export interface OpencodeConfigOptions {
  dataDir: string;
  controlSocket: string;
}

// The Flux prompt (flux-prompt.ts), its decision line following `ask` as the server's tools do,
// then the appended text.
const instructions = (role: string | undefined, ask: boolean, managed: boolean): string =>
  fluxPrompt.system(role, { ask, managed });

// `ask` false (the operator's ask-tool switch off, or a `chain` manager) starts the Flux server
// without flux_ask; `managed` (the session has a parent, ADR 0063 § 4) with flux_report.
const config = (
  options: OpencodeConfigOptions,
  session: string,
  instructionsPath: string,
  ask: boolean,
  managed: boolean,
) => ({
  $schema: 'https://opencode.ai/config.json',
  instructions: [instructionsPath],
  mcp: {
    flux: {
      type: 'local',
      command: [
        process.execPath,
        fluxMcpEntry(),
        ...(ask ? [] : ['--no-ask']),
        ...(managed ? ['--managed'] : []),
      ],
      environment: { FLUX_CONTROL_SOCKET: options.controlSocket, FLUX_SESSION: session },
      enabled: true,
    },
  },
});

export const createOpencodeConfig = (
  options: OpencodeConfigOptions,
): ((session: string, role?: string, ask?: boolean, managed?: boolean) => string) => {
  const dir = join(options.dataDir, 'opencode');
  mkdirSync(dir, { recursive: true });
  return (session, role, ask = true, managed = false) => {
    const instructionsPath = join(dir, `${session}.md`);
    const configPath = join(dir, `${session}.json`);
    writeFileSync(instructionsPath, instructions(role, ask, managed));
    writeFileSync(
      configPath,
      `${JSON.stringify(config(options, session, instructionsPath, ask, managed), null, 2)}\n`,
    );
    return configPath;
  };
};
