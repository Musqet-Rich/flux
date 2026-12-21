import type { AgentSpec, AgentTools } from '@flux/protocol';

// The read-only Help Agent, in ONE place (ADR 0008). The first-run seed (create-settings-store.ts)
// and a daemon-managed help session (create-help.ts) use the same definition, so a help session
// behaves identically whether or not a saved "Help" Agent still exists — the operator may have
// deleted it. This is the single source of truth for the role text.
//
// `role` and `tools` are non-optional here (unlike on `AgentSpec`), so both the seed and the help
// path can apply them without narrowing. The `deny` mode strips the agent's own Bash/Edit/Write;
// the Flux tools survive every mode (ADR 0023 § 5), and Read stays, so it reads the manual file its
// role card names (ADR 0063 § 10), and WebFetch/WebSearch stay available for the repository
// fallback the role describes. MultiEdit and NotebookEdit are denied too (ADR 0042 § 20), so no
// tool that writes a file is left and a nudge sequence goes straight to its compaction.
const role =
  "You are the Flux help agent. Answer the operator's natural-language questions about Flux " +
  'plainly and briefly. Read the Flux manual, at the path in your role card, rather than ' +
  "guessing. If the manual doesn't cover the question, consult the project's public " +
  'repository at https://github.com/Musqet-Rich/flux — use WebFetch to read a specific file or ' +
  'page there, and WebSearch only to find where something lives — then answer plainly. You ' +
  'cannot change their machine.';

export const helpAgentSpec: AgentSpec & { role: string; tools: AgentTools } = {
  name: 'Help',
  harness: 'claude',
  role,
  tools: { mode: 'deny', list: ['Bash', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'] },
};
