// The PreToolUse compaction guard's verdict (ADR 0063 § 6.5), pure: whether a tool call the
// running turn is about to make is denied, so a turn that never ends still reaches the
// compaction at a tool boundary rather than being killed mid-work. From the compaction warning a
// grace of 5 calls passes; past it, and at once over the deny threshold, every call is denied
// but the report and the notes write (with the read Claude needs before it). A top-level session has no `flux_report`, so it is denied
// every tool but the notes write and ends its turn with a reply.

export interface GuardFacts {
  // The tool's name as Claude gives it (`Bash`, `mcp__flux__flux_report`).
  tool: string;
  // The call reads or writes the session's notes file (`.flux/state.md`), which the compaction
  // reads.
  notesCall: boolean;
  // The session has a manager, so it reports with `flux_report`.
  managed: boolean;
  // Calls checked since the warning went into the turn, this one included; null when no warning
  // is pending.
  sinceWarning: number | null;
  // The context is over the deny threshold.
  overDeny: boolean;
}

export interface GuardVerdict {
  // Absent when the call may run; otherwise what the agent is told.
  deny?: string;
}

// The calls the warning leaves before the guard denies: enough to save the notes and report,
// fixed rather than a setting (ADR 0063, resolved question 3).
const grace = 5;

const reportTools = new Set([
  'mcp__flux__flux_report',
  // Until flux_notify goes (ADR 0063 build slice 9) a managed agent's instructions still end its
  // turn with one, and routing still wakes on it, so the guard lets it through as it does a
  // report.
  'mcp__flux__flux_notify',
]);

const managedText = 'compaction due: report and end your turn';
const topLevelText = 'compaction due: end your turn with a reply';

const due = (f: GuardFacts): boolean =>
  f.overDeny || (f.sinceWarning !== null && f.sinceWarning > grace);

const decide = (f: GuardFacts): GuardVerdict => {
  if (f.notesCall || !due(f)) return {};
  if (!f.managed) return { deny: topLevelText };
  return reportTools.has(f.tool) ? {} : { deny: managedText };
};

export const guardVerdict: {
  decide: typeof decide;
  managed: string;
  topLevel: string;
  grace: number;
} = { decide, managed: managedText, topLevel: topLevelText, grace };
