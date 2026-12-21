import type { PsRow, PsSample } from './ps-table.ts';

// Which processes in a sample are each session's (ADR 0063 § 14.1): every one carrying the
// session's `FLUX_SESSION`, plus the live descendants of its agent that carry none, since a
// process whose environment `ps` cannot read (an Apple platform binary on macOS, the agent's own
// shells among them) shows no marker while it is still in the agent's tree; so do the unmarked
// descendants of a marked process, as `/bin/sh` under a backgrounded `npm run dev`. A descendant that
// carries another session's marker is that session's. The agent is the daemon's own child, so
// it and every other child of the daemon (the command runner's, which carry no marker anyway) are
// never listed, nor the daemon itself, nor the harness's Flux processes: the Flux MCP server
// and the hooks the agent runs from the same entry.

export interface SelectInput {
  sample: PsSample;
  // The sessions that may own a process: the live ones.
  sessions: ReadonlySet<string>;
  daemonPid: number;
  // The Flux MCP entry's path (flux-mcp-entry.ts): a command line that names it is Flux's own.
  fluxEntry: string;
}

// The unmarked processes under `root`; a marked one is a root of its own, so the walk stops there.
const descendants = (
  root: number,
  children: Map<number, PsRow[]>,
  markers: Map<number, string>,
): PsRow[] => {
  const found: PsRow[] = [];
  const queue = [...(children.get(root) ?? [])];
  const seen = new Set<number>([root]);
  for (let row = queue.shift(); row !== undefined; row = queue.shift()) {
    if (seen.has(row.pid) || markers.has(row.pid)) continue;
    seen.add(row.pid);
    found.push(row);
    queue.push(...(children.get(row.pid) ?? []));
  }
  return found;
};

const byParent = (rows: PsRow[]): Map<number, PsRow[]> => {
  const children = new Map<number, PsRow[]>();
  for (const row of rows) {
    // macOS lists pid 0 as its own parent.
    if (row.pid === row.ppid) continue;
    children.set(row.ppid, [...(children.get(row.ppid) ?? []), row]);
  }
  return children;
};

// Each live session's processes, in the listing's order (pid order on both systems).
export const selectMembers = (input: SelectInput): Map<string, PsRow[]> => {
  const { rows, markers } = input.sample;
  const own = (row: PsRow): boolean =>
    row.pid === input.daemonPid ||
    row.ppid === input.daemonPid ||
    row.command.includes(input.fluxEntry);
  const owner = new Map<number, string>();
  for (const row of rows) {
    const session = markers.get(row.pid);
    if (session !== undefined && input.sessions.has(session)) owner.set(row.pid, session);
  }
  const children = byParent(rows);
  // The agents and every marked process, so each one's unmarked tree is its session's.
  for (const [pid, session] of new Map(owner)) {
    for (const row of descendants(pid, children, markers)) owner.set(row.pid, session);
  }
  const members = new Map<string, PsRow[]>();
  for (const row of rows) {
    const session = owner.get(row.pid);
    if (session === undefined || own(row)) continue;
    members.set(session, [...(members.get(session) ?? []), row]);
  }
  return members;
};
