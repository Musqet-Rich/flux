import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fluxMcpEntry } from './flux-mcp-entry.ts';

// Writes the per-session `.mcp.json` that injects the Flux tools into an agent (ADR 0008) and
// returns its path for `--mcp-config`. The MCP server is this package's flux-mcp entry (shared
// with the opencode writer via flux-mcp-entry.ts), run by the same Node binary as the daemon. A
// manager session (ADR 0025) additionally gets a separate `flux-manager` server, so the
// fleet-control tools never leak into an ordinary agent. That server is the same flux-mcp entry
// started with --manager, so the release ships no extra file (manager-tools.ts says why).

export interface McpConfigOptions {
  dataDir: string;
  controlSocket: string;
}

const serverEntry = (args: string[], socket: string, session: string) => ({
  command: process.execPath,
  args,
  env: { FLUX_CONTROL_SOCKET: socket, FLUX_SESSION: session },
});

// `manager` is the resolved session flag: only a manager session gets the `flux-manager` server,
// so a Builder (ADR 0063 § 1), which tree/place-session.ts never makes a manager, gets none.
// When false the config is byte-identical to a non-manager build (a single `flux` server).
// `managed` (the session has a parent, ADR 0063 § 4) starts the `flux` server with --managed,
// which lists flux_report; a top-level session never sees it.
export const createMcpConfig = (
  options: McpConfigOptions,
): ((session: string, manager: boolean, managed?: boolean) => string) => {
  const dir = join(options.dataDir, 'mcp');
  mkdirSync(dir, { recursive: true });
  const fluxEntry = fluxMcpEntry();
  return (session, manager, managed = false) => {
    const path = join(dir, `${session}.json`);
    const report = managed ? ['--managed'] : [];
    const config = {
      mcpServers: {
        flux: serverEntry([fluxEntry, ...report], options.controlSocket, session),
        ...(manager
          ? {
              'flux-manager': serverEntry([fluxEntry, '--manager'], options.controlSocket, session),
            }
          : {}),
      },
    };
    writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
    return path;
  };
};
