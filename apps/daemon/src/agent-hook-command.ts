import { fluxMcpEntry } from './flux-mcp-entry.ts';

// The command line of one of flux-mcp's agent hooks (hook-run.ts): the installed flux-mcp entry
// with the hook's mode flag, run by the daemon's own Node, so no new release asset is needed and
// a self-update replaces it in place.

// Claude runs a hook command through the shell; a data dir may hold a space.
const quoted = (word: string): string => `'${word.replaceAll("'", String.raw`'\''`)}'`;

export const agentHookCommand = (mode: string, controlSocket: string, session: string): string =>
  [process.execPath, fluxMcpEntry(), mode, '--session', session, '--socket', controlSocket]
    .map((word) => quoted(word))
    .join(' ');
