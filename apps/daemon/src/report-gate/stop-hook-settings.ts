import type { SessionStore } from '../create-session-store.ts';
import { fluxMcpEntry } from '../flux-mcp-entry.ts';
import { gateRole } from './gate-role.ts';

// The `--settings` value that installs the report gate's Stop hook (ADR 0042 § 19), or undefined
// when the gate does not cover the session, which then spawns exactly as before. Checked at every
// spawn and resume. The hook is the installed flux-mcp entry with `--stop-hook`, run by the
// daemon's own Node, so no new release asset is needed and a self-update replaces it in place.
// `--settings` adds it alongside the operator's own hooks (fixtures/claude/README-routing.md).

// Claude runs a hook command through the shell; a data dir may hold a space.
const quoted = (word: string): string => `'${word.replaceAll("'", String.raw`'\''`)}'`;

export const stopHookSettings =
  (controlSocket: string, gate?: boolean) =>
  (sessions: Pick<SessionStore, 'get'>, session: string): string | undefined => {
    if (gateRole(sessions, sessions.get(session), gate) === null) return undefined;
    const words = [process.execPath, fluxMcpEntry(), '--stop-hook'];
    const flags = ['--session', session, '--socket', controlSocket];
    const command = [...words, ...flags].map((word) => quoted(word)).join(' ');
    return JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command }] }] } });
  };
