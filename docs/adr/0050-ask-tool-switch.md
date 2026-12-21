# 0050: An operator switch takes flux_ask away from new sessions

Status: Superseded by 0063. Was accepted, 2026-12-05. Amends ADR 0023 § 5, alongside ADR 0042 § 3. Requested by the operator via the field marshal on 2026-12-05.

## Context

ADR 0023 § 5 made the Flux tools a floor no Agent can remove, `flux_ask` included. ADR 0042 § 3 already took `flux_ask` away from `chain` managers, since a manager blocked on a question stops its whole subtree. Some operators would rather every agent raised a decision in its reply and marked the turn blocked than stopped and waited on `flux_ask`: the question then reads like any other report, and the agent's turn ends instead of hanging on the phone.

## Decision

1. **An operator switch, `FluxSettings.askTool`, per daemon, on by default.** On is the behaviour before the switch. It is stored in its own `settings` row (`ask_tool`), so a rolled-back daemon never meets the key in the `flux` row, and `settings.get` sends it whatever the chain gate. The PWA shows it only from a box that sends it.
2. **It applies at spawn only.** Every spawn, respawn and resume reads it: off, the agent gets no `flux_ask` (Claude's and opencode's `flux` server start with `--no-ask`; pi gets `FLUX_ASK_TOOL=off` and its extension skips the tool). A running agent keeps the tools it was spawned with, since an MCP server's tool list is fixed when it starts. The rest of the floor (`flux_notify`, `flux_compact`, `flux_file_send`, `flux_help`, the PR tools) is unchanged.
3. **A stray call is refused.** The supervisor pool records, per session, whether its latest agent was spawned with the switch off; the control handler refuses that session's `flux_ask` (`bad_params`), telling the agent to put the question in its reply and end the turn with `flux_notify` level `blocked`, the question in `needs:`. A `chain` manager keeps its own refusal (ADR 0042 § 3). The record is in memory and keyed by session, cleared when the pool closes the session's agent. Clearing at close also drops it for the old agent's close grace, and it stays dropped if the close throws; that agent was spawned without `flux_ask`, so only a truly stray call can slip through.
4. **ADR 0023 § 5 is amended**: the Flux tools stay a floor no Agent can remove, except `flux_ask`, which a `chain` manager never has (0042 § 3) and which the operator may switch off for the box.

## Consequences

- Switching off affects only sessions started or restarted afterwards; a long-running session keeps asking until it is restarted.
- Agents spawned without `flux_ask` reach the operator through their report: a `blocked` notify with the question in `needs:` pushes and shows in the tree as any blocked turn does.
- The system prompt follows the same per-spawn decision (`flux-prompt.ts`, `fluxPrompt.system(appended, { ask })`), so it always agrees with the tool list. Off, the decision line reads: "For any material decision (design choices, destructive actions, ambiguous requirements), do not guess: raise it in your reply with the problem, your recommendation and the options, then end the turn with flux_notify level "blocked" and the question in needs: (status / needs / next), even when you are answering the operator's own message." It names the report format, since the field marshal has no format line, and says the blocked notify holds on the operator's own turn too, where ADR 0049's reply-is-status line otherwise needs no notify (0049 § 4 keeps `blocked` as the path for real decisions on any turn). A `chain` manager gets the same line, and its own chain line keeps only what is a manager's: a manager waiting on an answer would stop its subtree, and a question it raises is answered by an ordinary message.
- The report gate (ADR 0042 § 19) follows it too: a captain spawned without `flux_ask` is told to end with `done`, or `blocked` with the question in `needs:`, never to use `flux_ask`. A manager's texts are unchanged.
- Because the record is keyed by session, an older agent still closing beside a fresh one is judged by the fresh one's spawn: a call it makes in that window may be refused even though it was given the tool. The window is the old agent's close grace, and the agent is being killed anyway.
