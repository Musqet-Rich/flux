# 0063: Agent tools from first principles for v2.0.0: Director, Lead, Builder; one report tool; daemon-owned waits and compaction; a shared folder, a manual and a spend page

Status: accepted, 2026-12-20. Every point under § Decision is the operator's decision of 2026-12-20, except the points marked "Added by this ADR", which fill in detail the decisions left open. § Resolved questions records the questions the first draft left open; each takes the answer the draft recommended, as a default the operator may still override.

Amends ADR 0008 (floor tools), 0025 (manager agent), 0042 (hierarchy, routing, report gate, escalation), 0045 (PR poller), 0046 (fleet triage tools), 0057 ("needs you" latch) and 0061 (agent-chosen pushes). Supersedes ADR 0036 (file send), 0050 (ask-tool switch), 0055 (any notify passes the gate), 0056 (manager compact queue) and 0058 (background PR wait) once built. Past ADRs keep their old role names; read them by depth (depth 0, 1 and 2 of ADR 0042 are the Director, Lead and Builder here).

## Context

Flux v1.8.0 gives agents 17 tools (7 on every session, 10 for managers) and about 15 daemon mechanisms that decide what each call means. A friction review found the same faults again and again:

1. **Silent stalls.** A Builder with an open PR sits idle because it never armed a wait. A blocking `flux_ask` or `flux_session_wait` holds a turn open until the 30-minute MCP cut-off.
2. **Noise.** Wakes depend on parsing free text (`status / needs / next` in a `flux_notify` summary). A garbled report wakes by accident, and so can a monitor's quiet tick. Stuck-entry clocks page the operator about a child whose manager is alive and about to act.
3. **Compaction interrupts work.** Agents call `flux_compact` at poor moments, the nudge-before-write sequence holds writes, and a silent stop after compaction goes unnoticed.
4. **Hidden text.** Many tools carry text meant for a person in an argument the PWA does not show. The PWA also shows only the last text block of some turns, so earlier text in the same turn is lost from view.
5. **Structure.** The tree allows a Builder directly under the top, managers cannot open managers below the top, the role names are military, and a broadcast is repeated down the tree as if it were a fresh order.
6. **Files and help.** `flux_file_send` offers one file at a time in the chat, and `flux_help` spends a tool call to read rules that belong in the prompt.
7. **Spend is invisible.** No single view shows how close each account is to its limits or which sessions burn the tokens.
8. **PWA upkeep.** The sidebar overflows with many sessions, and the archive lists sessions that have been deleted.

Every tool needs one purpose and one moment of use.

## Decision

### 0. Principles

1. **Built for the operator, usable by anyone.** The design target is one operator running a fleet. Nothing may depend on that operator's own setup (one account, one machine, one folder), so an outside user gets the same product.
2. **The PWA serves any device.** Phone, tablet and desktop get the same features; no view is desktop-only.
3. **The daemon runs anywhere.** On the operator's own machine or on a remote server. Nothing assumes the PWA and the daemon share a disk or a network.
4. **The relay is blind and dumb.** It moves sealed envelopes and never reads, stores or routes on content (ADR 0003). Every feature here, files and spend included, travels end to end between daemon and PWA.

### 1. Roles and tiers

1. **Names.** The public roles are **Director**, **Lead** and **Builder**, in every tool, prompt, doc, error text and PWA label. The human is "the operator". No military terms and no master/slave terms anywhere.
2. **Fixed tiers by depth, enforced by the daemon.** The Director is depth 0 and there is one per daemon; it opens Leads only. A Lead is depth 1 and opens Builders only. A Builder is depth 2 and gets no tool that opens anything. The role follows the depth, so there are no recursive managers.
3. **Caps.** At most 8 live Leads under the Director and 8 live Builders per Lead. Archived sessions do not count.
4. **No approval to open.** Opening needs no operator approval; the daemon shows the operator an info card for each open.
5. **Top-level and managed.** A top-level session is one the operator manages directly: the Director, or any session with no parent. A managed session is one with a parent.

### 2. The tool set

| Tool                                     | Who                               | Purpose                                                                                                                                                                                                                 |
| ---------------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `flux_report(kind, status, needs, next)` | managed sessions only             | The one upward call, at every turn end. `kind`: `progress`, `done`, `blocked`, `question`. `needs`: `none`, `manager`, `operator`.                                                                                      |
| `flux_choices(options)`                  | top-level sessions only, optional | Quick-reply buttons for the question in the current reply. The free-text box stays open.                                                                                                                                |
| `flux_push(text)`                        | top-level sessions only, optional | Rings the operator's phone. For emergencies only.                                                                                                                                                                       |
| `flux_pr(pr)`                            | every session                     | Read a PR's cached state and subscribe to it.                                                                                                                                                                           |
| `flux_open(repo, branch, …)`             | Director, Lead                    | Open a session one tier below.                                                                                                                                                                                          |
| `flux_send(to, text, fresh?)`            | Director, Lead                    | Order one session, a list, or `children`. A multi-target send is labelled as a broadcast. `fresh` clears the agent and keeps the session and worktree; a plain send to an exited or archived Builder revives it (§ 13). |
| `flux_read(target?, full?)`              | Director, Lead                    | No target lists the scope with each last report; a target gives its digest; `full` gives unclipped payloads.                                                                                                            |
| `flux_update(target, title?, archive?)`  | Director, Lead                    | Rename or archive.                                                                                                                                                                                                      |

Removed: `flux_ask`, `flux_notify`, `flux_session_wait`, blocking and background `flux_pr_wait`, `flux_compact`, `flux_file_send`, `flux_help`, `flux_session_answer` (an answer is a send), and the `report: each/batch` modes. `flux_pr_status`, `flux_sessions_list`, `flux_session_read`, `flux_events_read`, `flux_session_open`, `flux_session_send`, `flux_session_broadcast`, `flux_session_close` and `flux_session_rename` fold into the tools above.

A Builder sees 2 tools (`flux_report`, `flux_pr`), a Lead 6, the Director 7 (`flux_choices`, `flux_push`, `flux_pr` and the four manager tools), and a parentless session that opens nothing 3.

### 3. Talking to the operator (top-level sessions)

1. **The chat reply is the message.** A top-level session is never forced to call a tool. Its reply carries its status and its questions; there are no level or needs fields.
2. **No blocking questions.** A question is a normal readable reply, never hidden by the UI.
3. **Quick replies are optional.** `flux_choices` adds buttons for the current question. The free-text box is always open beside them, and the buttons go when the operator answers.
4. **A push is an emergency.** `flux_push` is how a top-level session says it needs the operator now. Push pacing (one per 5 minutes), quiet hours and box notices from ADR 0060 and 0061 still apply.

### 4. Reporting (managed sessions)

1. **A managed session must call `flux_report` at every turn end.** The Claude Stop hook blocks a managed turn that has not reported, once per turn. Any kind passes, `progress` included.
2. **Reports are cards.** The PWA renders every `flux_report` as a visible card. Text meant for a person goes in the reply or the report, never only in a tool argument.
3. **`needs: operator` still goes up the chain.** It wakes the session's manager with the need marked as the operator's; only a top-level session reaches the operator (§ 8).

### 5. Wake rules

1. **Typed fields only.** A report wakes the manager if and only if `kind` is `question`, `blocked` or `done`, or `needs` is not `none`. Everything else goes to the digest, which rides along with the next wake or flushes within 60 minutes. No text is parsed.
   - Amended in 2.0.2: an undelivered `question`, `blocked`, `done`, need, silent stop or crash is never replaced by the child's later report; only routine progress and an older restart note are. Before, the newest report replaced whatever was waiting, so a routine one could hide a question. Each waking report of one turn has its own 600 characters in the entry.
2. **One rule for silence.** A managed turn that ends without a report (a crash, or a harness with no Stop hook) wakes the manager once. This replaces the idle lane, late completion and `stopped` paths.
3. **Pacing and breakers stay.** The 5-second gather, the 2-minute gap and the storm breakers are unchanged.
4. **Sessions do not wait.** A session ends its turn and the daemon wakes it: on a report from below, on a PR change (§ 7), on a send, or after compaction (§ 6).
5. **Broadcasts are labelled.** Each recipient of a multi-target `flux_send` gets the text prefixed "Broadcast from <sender> to N sessions: act on it, do not relay it."

### 6. Compaction

1. **Daemon-only.** No agent tool compacts.
2. **Warn at 150k.** Once a session's context passes 150k, the daemon tells it that it will be compacted at the end of this turn and to prepare (save its notes to `.flux/state.md`).
3. **Report first, then compact.** At the turn end the report (for a managed session) is logged first; then the daemon compacts. No separate post-compaction report is needed.
4. **Wake at once.** When compaction ends the daemon starts a `self` turn: "compacted; resume from `.flux/state.md`". That turn reports and routes like any other, so a silent stop after compaction wakes the manager under § 5.2.
5. **Guard against a turn that never ends.** From the warning, a PreToolUse hook lets a grace number of tool calls through, then denies every tool except `flux_report` with "compaction due: report and end your turn". At 200k it denies at once. A top-level session, which has no `flux_report`, is denied every tool and ends its turn with a reply. The session stops cleanly at a tool boundary and is never killed mid-work. As built (slice 13), the guard acts only while a warning is pending, and the notes file's read and write always pass, so the turn can still save its notes; `docs/architecture.md` has the detail.

### 7. PR subscription

A session is subscribed to every PR it opens or reads through `flux_pr`. The daemon wakes it on a review, checks finished, a conflict or a merge. A wasted turn beats a stall.

### 8. Paging

1. **Only top-level sessions page.** The daemon pages the operator only when a top-level session needs them (`flux_push`) or is not responding: down, crashed, breaker tripped, or a wake not taken for 30 minutes. Not responding is detected by the daemon, never reported by the agent.
   - Amended in 2.0.2: time a manager spends in a turn does not count towards the 30 minutes. A single turn that has run for 2 hours is taken as hung: what has waited 30 minutes behind it goes up, or to the phone.
2. **Everything below escalates up.** A Builder's or Lead's need, crash, breaker or untaken wake goes to its manager, never to the operator. A need the operator has already been shown runs no stuck clock.

### 9. Shared files

1. **One shared folder per daemon.** Set in the daemon's settings; the default is `~/.flux/files`. Sessions hand over a deliverable by writing it there. `flux_file_send` is removed.
2. **A browser in the PWA,** beside the repo browser. Markdown renders on click; other types download. A "Recent" view comes first and names the session that wrote each file.
3. **Paths are links.** A shared-folder path in a reply or a report renders as a link to that file. Display only: the text is unchanged.
4. **Contained.** The daemon serves only inside the folder's root: no `..`, and no symlink that resolves outside it.
5. **Read-only first.** Upload from the PWA is a later change.

### 10. The manual, the role card and the Help page

1. **One manual.** A single Markdown manual ships with the daemon and serves agents and people alike. `flux_help` is removed.
2. **The role card.** Each session's system prompt carries a short card inline (about 200 tokens): its role, its tools, the report rule, and the manual's path for detail.
3. **The Help page.** The PWA has a Help page that renders the same manual. One source, so the two never drift.

### 11. Spend page

1. **Per-account rows on top.** For each account the daemon has seen: weekly and 5-hour use as a percentage, the next reset, a projection to the reset at the current rate, and a stop line.
2. **Per-session tokens below,** grouped under each Lead: tokens today and over 7 days, biggest first.
3. **It only shows.** The stop line is a marker on the row, not a limit. The daemon never pauses, refuses or slows a session because of spend. Most users run one account, so nothing here assumes several.

### 12. Release: v2.0.0, a clean break

1. **No aliases.** v2.0.0 ships the tool set in § 2 and nothing else.
2. **Old names fail helpfully.** Calling a removed tool returns a short error naming its replacement, for example "`flux_notify` was removed in Flux 2.0: call `flux_report` (managed) or reply normally (top-level)", so an agent on an old prompt corrects itself.
3. **The wire stays additive.** New events (`report`, `choices`, `push`, `open`, a `conflict` PR change, `process`) and role fields are additions, so a cached PWA keeps syncing and old events still render. The break is in the agent tools, not the protocol.

### 13. Builder reuse

1. **Reuse first.** A Lead reuses an idle Builder for the next piece of work and opens a new one only to run work in parallel. The role card says so.
2. **Fresh.** `flux_send(to, text, fresh: true)` runs the daemon's own clear on the target (`sessions.clear`, ADR 0034: a new context in the same session and worktree, the same on every harness), then delivers the text. It never writes the agent's own `/clear`, which would leave the daemon unaware of the new context.
3. **Revive.** A plain `flux_send` to a Builder whose agent has exited resumes it with its context (the harness's own resume). Added by this ADR: a plain send to a Builder the Lead archived unarchives it and resumes it the same way; it counts against the cap of 8 again, and at the cap it is refused.
4. **Fresh is refused on unfinished work.** The daemon refuses a fresh send to a Builder whose worktree has uncommitted changes or which published a PR that is still open, with an error naming which. Added by this ADR: a PR the Builder only read through `flux_pr` does not count, and a fresh send to an archived Builder runs the same checks, then unarchives it (counted against the cap) and clears it. A plain send (revive) is never refused for either.

### 14. Process registry

1. **The daemon records what a session spawns.** Every process started through a session's agent (its shell commands, background jobs included) is recorded with its owner session, pid, command line and start time. The marker is the session's `FLUX_SESSION` value, which the daemon already sets in the agent's environment (`create-agent-commands.ts`) and every child inherits. Neither the process group nor the parent chain is enough: Claude starts each shell in its own group and session, so `npm run dev &` is reparented to pid 1 in a group unrelated to the agent once its shell exits. The registry reads each process's environment (`ps eww` on macOS, `/proc/<pid>/environ` on Linux) and adds the agent's live descendants as a fallback. It samples while the session runs and keeps the last known members between turns (opencode's agent exits at each turn end, ADR 0027). Added by this ADR: the agent itself and the harness's own Flux processes (the Flux MCP server, opencode's server) carry the marker too and are never listed. A process that clears its environment, one started by a service manager such as launchd or systemd, and, on macOS, an orphaned Apple platform binary whose environment `ps` cannot read with System Integrity Protection on (`/usr/bin/ssh`, `/bin/sleep`), are out of scope once they leave the agent's tree; commands the operator runs through the command runner (`shell.run`, ADR 0026) are not the agent's and are not tracked.
2. **Archive and delete stop them.** Archiving or deleting a session (in v2 a close is an archive, § 2) sends SIGTERM to each recorded process still alive, then SIGKILL after the close grace. A process that has already exited, or whose pid now belongs to a process with another start time, is left alone.
3. **The session page lists them.** The PWA shows a session's live processes (command, pid, age) with a stop button on each. Stop is SIGTERM, then SIGKILL after the grace. The list travels as a `process` event and a `process.stop` RPC, end to end like everything else.
4. **It only tracks.** No limits, quotas or automatic kills beyond archive and delete. Flux does not deliberately stop a recorded process on an interrupt, a clear, a restart or a daemon update; the existing group kill of an agent that outlives its close grace (`kill-child-group.ts`) still takes anything left in the agent's own group.

### 15. PWA resource meter

1. **Measure only.** The PWA shows a small meter of its own health so the operator can see when it is struggling. Fixing what it finds is later work.
2. **Portable signals.** Event-loop lag (timer drift, sampled only while the page is visible, since browsers throttle timers in a hidden tab), DOM node count, daemon events per second, rendered message count, and JS heap where the browser exposes it (`performance.memory`); a signal the browser lacks shows as blank, never as zero.
3. **Thresholds are settings.** Each signal has an amber and a red threshold in the PWA settings, with defaults; the meter takes the worst colour among its signals.
4. **Samples go to the daemon log.** Added by this ADR: the PWA sends a sample at a fixed interval (and on each colour change) to the daemon, which writes it to its process log (stderr and the log file), never to the event log, so samples neither sync to devices nor count in the events-per-second signal. Samples travel sealed like every other message, and the daemon never acts on one.

### 16. Parked

1. **Multi-account (B4)** is not in v2. It is more complicated than it looks. The spend page (§ 11) shows every account the daemon has seen but adds no switching or balancing.
2. **PWA performance fixes (D3)** wait for the meter's data.

## Consequences

1. The agent surface shrinks from 17 tools to 8, and no session sees more than 7. Each tool has one moment of use. Prompts get shorter, and the role card replaces most of the prompt's rules.
2. Routing becomes a table over two typed fields, testable without free-text fixtures. Text parsing, trailing-question detection, the ask registry, last call, session waits and background PR waits go.
3. No turn is held open by Flux, so the 30-minute MCP cut-off and its reconnect logic stop mattering.
4. A wasted wake (a PR change the session did not need, a resume with nothing to do) is the accepted price of never stalling.
5. The Stop hook and the PreToolUse guard are Claude features. On pi and opencode a missing report is caught only by § 5.2 after the turn, and compaction keeps their current behaviour.
6. A tree built under v1.8.0 can hold a Builder directly under the Director (depth 1). The daemon keeps such a session as a Builder until it is archived and refuses new placements of that shape.
7. Agents on prompts written for v1.x hit errors on their first old call; the error names the fix. Operators' own prompts and skills need updating, and the release notes list every old name with its replacement.
8. The shared folder is a new path the daemon serves to paired devices. Its containment rule is a security boundary and is tested as one.
9. The spend page never enforces, so a runaway session is still stopped only by the existing breakers or by the operator.
10. Reused Builders keep their worktree, so a Lead stops paying for a fresh checkout per task, and a fresh send can never throw away unfinished work.
11. A process an agent starts no longer outlives its session unnoticed. One that deliberately leaves the process tree still can (§ 14.1).
12. The resource meter costs a little of what it measures (one sampling timer and a periodic message to the daemon).

## Build slices

Each slice is one PR of about 600 changed lines or fewer, lands green on its own, and leaves a release cut after it working. Slices are in dependency order; independent fixes come first so they ship early. Paths are under `apps/daemon/src/` unless they start with `apps/pwa/` or `docs/`. Tool removals land before the v2.0.0 cut but are only released in it (slice 31).

1. **PWA: every assistant text block in a turn.**
   - Scope: a turn with several text blocks between tool calls shows all of them, in order. Today `apps/pwa/src/components/fold-wake-turns.ts` keeps only the last `msg.assistant` row of a notified wake turn (`findLast`); check `SessionTimeline.vue`, `LiveBubble.vue` and `useSessionTimeline.ts` for the same cut.
   - Amended 2026-12-21 by operator decision: a wake turn keeps every text row out of its fold whether or not it was notified (`docs/design/manager-hierarchy.md` § 7, Rendering).
   - Depends on: nothing.
   - Checks: a turn of text, tool, text, tool, text renders three text rows in order in a live turn, a folded wake turn and a reloaded log; a single-block turn is unchanged.
2. **PWA: the sidebar scrolls on its own (F1).**
   - Scope: `TreeSidebar.vue`, `SessionTree.vue`, `TreeDrawer.vue`: the session list scrolls inside the sidebar; the header and footer stay put; the page itself does not scroll.
   - Depends on: nothing.
   - Checks: with 60 sessions the list scrolls and the last row is reachable on a 360 px phone and a desktop; the selected row scrolls into view on open; with 3 sessions nothing changes.
3. **PWA: deleted sessions hidden from the archive (F2).**
   - Scope: `ArchivedSessions.vue` and the session list it reads: a session nothing can be done with is not listed (see Resolved question 9 for the exact rule).
   - Depends on: nothing.
   - Checks: a deleted session never appears in the archive or its count; an archived session that can be reopened or deleted still appears; the count matches the rows.
4. **Tiers by depth.**
   - Scope: `tree/depth-limit.ts`, `tree/tree-rules.ts`, the opens-chain rule in `tree/`, `tree/place-session.ts`, `tree/no-plain-manager.ts`, `tree/one-root.ts`, `tree/child-cap.ts`, `manager/open-target.ts`, `create-mcp-config.ts` (a Builder gets no manager server), `chain-gate.ts`; protocol `tree-methods.ts` for a `role` field and an `open` info event.
   - Depends on: nothing.
   - Checks: the Director's open lands at depth 1 with manager tools; a Lead's open lands at depth 2 with none; a Builder calling open is refused; the ninth live Lead and the ninth live Builder under one Lead are refused, and archiving one frees a place; an operator-chosen parent obeys the same tiers; a v1.8.0 depth-1 worker keeps running as a Builder; each open emits one `open` event.
5. **`flux_report` and the `report` event.**
   - Scope: `flux-mcp.ts`, a `report` request in `create-control-socket.ts`, a report handler beside `create-notifier.ts`, `pi/flux-pi-extension.ts`, `opencode/create-opencode-config.ts`, `create-mcp-config.ts` (listed only when the session has a parent); `packages/protocol` `event-payloads.ts` and `guards.ts`.
   - Depends on: 4.
   - Checks: guards accept every `kind` and `needs` and reject others; a top-level call is refused with a clear message; a managed call logs one `report` event with typed fields; the tool is listed on all three harnesses for a managed session only.
6. **Typed wake rules.**
   - Scope: `routing/classify-turn.ts`, `routing/route-plan.ts`, `routing/route-turn.ts`, `routing/turn-outcome.ts`, `routing/idle-lane.ts`, `routing/late-completion.ts`, `routing/digest-flush.ts`, `manager/report-mode.ts`, `chain-floor/chain-tools.ts`, `chain-floor/create-report-store.ts`.
   - Depends on: 5.
   - Checks: a table over every `kind` × `needs` gives wake or digest; status text never changes the verdict; an unreported managed turn wakes the manager exactly once; `needs: operator` wakes the manager with the need marked; the `report` modes are gone from schemas and a store migration drops their column cleanly.
7. **Report gate on `flux_report`.**
   - Scope: `report-gate/gate-verdict.ts`, `report-gate/check-stop.ts`, `report-gate/gate-role.ts` (managed means has a parent), `report-gate/run-stop-hook.ts`; `routing/trailing-question.ts` removed.
   - Depends on: 5.
   - Checks: a managed turn with no report is blocked once with one fixed message; any kind passes; an operator turn and a `self`-only turn pass; a top-level session is never gated; the second stop passes (`stop_hook_active`).
8. **`flux_choices` and `flux_push`.**
   - Scope: both tools in `flux-mcp.ts`, the pi and opencode equivalents, `choices` and `push` events in `packages/protocol`, push delivery through the existing push rules (`web-push/`, quiet hours, pacing); listed for top-level sessions only.
   - Depends on: 4.
   - Checks: a managed session does not see either tool; `flux_push` sends one push and a second inside 5 minutes is held; quiet hours hold it with a box notice; `flux_choices` logs one event tied to the current turn and a later choices call replaces it; neither is ever required at turn end.
9. **Remove `flux_ask` and `flux_notify`.**
   - Scope: `create-ask-registry.ts`, `create-ask-tool-spawns.ts`, `open-asks.ts`, `settle-asks.ts`, `manager-asks.ts`, `manager/answer-target.ts`, `routing/released-asks.ts`, `routing/wake-question.ts`, `routing/parse-report.ts`, last call in `delivery/stuck-clock.ts` and `delivery/create-escalation.ts`, the ask-tool switch in settings, both tools in `flux-mcp.ts`, `pi/flux-pi-extension.ts`, `claude/compile-claude-tools.ts`.
   - Depends on: 6, 7, 8.
   - Checks: no harness lists either tool; old `ask` and `notify` events still render; a send to a child is never refused for an open ask; the settings migration drops the switch without losing other settings.
10. **PR subscription and `flux_pr`.**
    - Scope: `pr-poller-diff.ts` (a `conflict` change from `mergeable`), `pr-watch-store.ts`, `pr-cache.ts`, `create-pr-wakes.ts` (waits become subscriptions), `pr-tools.ts` (`flux_pr` replaces `flux_pr_status`), `pr-control.ts`; protocol `pr.changed` kinds.
    - Depends on: nothing.
    - Checks: opening a PR and reading one through `flux_pr` both subscribe; review, checks finished, conflict and merge each wake the owner once per change; a head push alone does not wake; an archived owner is not woken; a restart keeps subscriptions.
11. **Remove blocking waits.**
    - Scope: `manager-wait-tool.ts`, `manager/create-session-waits.ts`, `manager/wait-*.ts`, `manager/render-wait.ts`, `wait-again.ts`, `pr-wait-met.ts`, `pr-wait-since.ts`, `pr-wake-store.ts` (migrated into subscriptions), the wait paths in `flux-mcp.ts`.
    - Depends on: 10.
    - Checks: neither wait tool is listed; a pending v1.8.0 PR wake row becomes a subscription on upgrade; no MCP call stays open past one round trip.
12. **Daemon compaction and resume.**
    - Scope: `create-context-sequence.ts`, `sequence-run.ts`, `sequence-steps.ts`, `nudge-texts.ts`, `auto-compact/*` (one rule), `manager/create-compact-queue.ts`, `create-context-tracker.ts`, `context-level.ts`; `flux_compact` removed from `flux-mcp.ts` and `create-control-socket.ts`.
    - Depends on: 7.
    - Checks: crossing 150k sends one warning in the running turn; the turn's report is logged before compaction starts; compaction's end starts one `self` resume turn; a resume turn that stops unreported wakes the manager; a write arriving during compaction is delivered after it, in order.
13. **PreToolUse compaction guard.**
    - Scope: a hook beside `report-gate/stop-hook-settings.ts` and `run-stop-hook.ts`, a `tool.check` request in `create-control-socket.ts`, per-turn tool counts in `supervisor-turns.ts`.
    - Depends on: 12.
    - Checks: after the warning the grace count of calls passes and the next non-report call is denied with the fixed text; at 200k the first non-report call is denied; `flux_report` always passes; a top-level session is denied every tool and its turn ends with a reply; a hook that cannot reach the daemon allows the call.
14. **Paging only from the top level.**
    - Scope: `delivery/create-escalation.ts`, `delivery/stuck-clock.ts` (one 30-minute untaken-wake clock), `delivery/manager-down.ts`, `delivery/storm-breaker.ts`, `delivery/escalation-sides.ts`, the phone routing in `routing/` (`phone-rule.ts` and its sibling).
    - Depends on: 6, 8, 9.
    - Checks: a Builder's untaken wake goes to its Lead, a Lead's to the Director; a down Lead's entries move to the Director; a Lead's tripped breaker wakes the Director and pushes nothing; a top-level session down, crashed, tripped or 30 minutes past a wake pages once; a need already shown runs no clock.
15. **`flux_open` and `flux_update`.**
    - Scope: `flux_session_open` becomes `flux_open` (role from depth, no role argument); `flux_session_close` and `flux_session_rename` fold into `flux_update`; `manager-tools.ts`, `create-manager-ops.ts`, `manager/update-target.ts`.
    - Depends on: 4.
    - Checks: `flux_open` from a Director makes a Lead and from a Lead a Builder; `flux_update` renames, archives, or both in one call; a session outside the caller's scope is refused; the old tools are no longer listed.
16. **`flux_send` with labelled broadcasts (E2).**
    - Scope: `flux_session_send`, `flux_session_broadcast` and `flux_session_answer` fold into `flux_send(to, text, fresh?)`; `manager-broadcast.ts`, `manager-send-tool.ts`, `manager/send-to-target.ts`. The `fresh` argument is not built here; slice 21 adds it with its refusals, so no build ships a fresh send that can discard unfinished work.
    - Depends on: 4, 9.
    - Checks: a single target gets the text unchanged; a list or `children` gets the broadcast prefix with the sender's name and the count; a recipient that is itself a Lead receives the prefix and the manual says not to relay it; a target outside scope is refused.
17. **`flux_read`.**
    - Scope: `flux_sessions_list`, `flux_session_read` and `flux_events_read` fold into `flux_read(target?, full?)`; `manager/render-*.ts`.
    - Depends on: 5.
    - Checks: no target lists the caller's scope with each last report in full; a target gives its digest and turn in flight; `full` returns unclipped payloads; a target outside scope is refused.
18. **PWA: report, choices, push and open cards.**
    - Scope: `apps/pwa/src/components/AskCard.vue` and `store/open-ask.ts` removed; `EventItem.vue`, `SessionTimeline.vue`, `describe-event.ts`, `describe-routing.ts`, `Composer.vue`, `useSessionTimeline.ts`.
    - Depends on: 4, 5, 8, 9.
    - Checks: a `report` renders as a card with kind, status, needs and next; `choices` shows buttons under the reply, the text box stays focused and usable, and the buttons go once the operator answers by button or text; a `push` shows as a marked row; an `open` shows one info card; a broadcast shows labelled as one; old `ask` and `notify` events still render.
19. **Shared folder: daemon side; remove `flux_file_send`.**
    - Scope: a `sharedFolder` setting in `create-settings-store.ts` (default `~/.flux/files`, created on first use); `shared.list`, `shared.recent` and `shared.read` RPCs reusing `file-content.ts` (a prefix of their own: `files.changed` and `fs.*` are per-session worktree calls); the writer of each file taken from the session's own write events; `flux_file_send`, `copy-offered-file.ts` and the offer path removed.
    - Depends on: nothing.
    - Checks: a list and a read inside the root succeed; `..`, an absolute path and a symlink resolving outside the root are each refused; a file written by a session shows that session as its writer in `shared.recent`, newest first; changing the setting moves the root with no restart; `flux_file_send` is not listed; old file-offer events still render.
20. **Shared folder: PWA browser and clickable paths.**
    - Scope: a Shared tab beside the repo browser (a new `SharedFilesView.vue` and its route; `FilesView.vue` is the repo browser and stays), Recent first then the folder tree; Markdown through the existing renderer, other types as downloads; a path inside the shared root in any reply or report renders as a link.
    - Depends on: 19.
    - Checks: Recent lists files with writer and time; clicking `.md` renders it and any other type downloads it; a path in a reply opens the file, and the copied text is unchanged; a path outside the root stays plain text; works on a 360 px phone.
21. **Builder reuse: fresh and revive (E1).**
    - Scope: the `fresh` argument of `flux_send` (`sessions.clear` in `session-lifecycle.ts`, then the send) and the revive path (a plain send to an exited or archived Builder resumes it); the refusal check in `manager/reuse-gate.ts` (uncommitted changes from `create-git-service.ts`; a PR the Builder published, `asked` null in `pr-watch-store.ts`, whose cached state is open); unarchive on revive in `session-lifecycle.ts`, counted by `tree/tiers.ts`.
    - Depends on: 10, 15, 16.
    - Checks: fresh keeps the session id and worktree and the agent has no prior context; fresh with an uncommitted change and fresh with an open PR it published are each refused with an error naming the cause, and nothing is cleared; a PR it only read, or one already merged, does not refuse; a plain send to an exited Builder resumes it with its context; a plain or fresh send to an archived Builder unarchives it (fresh after its checks), and at the cap of 8 it is refused; a plain send is never refused for dirty work or an open PR.
22. **The manual and the role card; remove `flux_help`.**
    - Scope: one manual file shipped with the daemon, rewritten for v2.0.0 (`help/manual.ts` reads it); a role card of about 200 tokens per role in `flux-prompt.ts` and `chain-floor/chain-prompt.ts` naming the role, its tools, the report rule, "reuse a Builder first, open one only for parallel work" on the Lead's card (§ 13), and the manual's path; `flux_help`, `help/help-lookup.ts`, `help/run-help.ts`, `help-agent-spec.ts` and `ensure-help-repo.ts` removed where only `flux_help` uses them.
    - Depends on: 9, 11, 12, 15, 16, 17, 19, 21 (the card names the final tools).
    - Checks: each role's card is at most 250 tokens and names exactly that role's tools; the Lead's card carries the reuse rule; the manual path in the card exists on an installed daemon; the manual mentions no removed tool except in its "Changes in 2.0" section; `flux_help` is not listed.
23. **PWA: Help page.**
    - Scope: `HelpModal.vue` becomes a Help page with its own route that renders the manual fetched from the daemon, with headings as an index.
    - Depends on: 22.
    - Checks: the page shows the same text the daemon ships (one fetch, no copy in the PWA bundle); index links scroll to headings; it works on a phone; a daemon on an older version shows its own manual.
24. **Spend: daemon side.**
    - Scope: a `spend.read` RPC: per-account rows from `account/create-account-usage.ts` (weekly and 5-hour %, reset, projection to reset at the rate since the last reset, the stop line from a per-account display setting); per-session tokens today and over 7 days folded from `turn.ended` usage (`session-cost.ts`), grouped by Lead.
    - Depends on: 4.
    - Checks: a fixture of turns gives the right sums for today and 7 days across midnight in the daemon's time zone; Builders fold under their Lead with the Lead's own tokens; the projection is blank until two readings exist; one account gives one row; no code path reads the stop line except the RPC.
25. **Spend: PWA page.**
    - Scope: a Spend page (route and menu entry): account rows on top, sessions grouped under each Lead below, biggest first; the stop line drawn as a marker.
    - Depends on: 24.
    - Checks: rows sort by 7-day tokens, biggest first, within and across groups; a Lead group folds; the stop line is a marker only and no control on the page changes a session; works on a 360 px phone; numbers refresh on a live `rate_limit` event.
26. **Rename in the PWA.**
    - Scope: `SessionTree.vue`, `SessionTreeRow.vue`, `TreeRowMenu.vue`, `tree/tree-chip.ts`, `tree/tree-hint.ts`, `tree/parent-choices.ts`, `NewSessionView.vue`, `AgentsEditor.vue`, `FluxSettingsForm.vue`.
    - Depends on: 4.
    - Checks: tree rows show Director, Lead and Builder by depth; no retired role name appears in `apps/pwa`.
27. **Rename in prompts, texts and docs.**
    - Scope: `delivery/wake-text.ts`, `routing/entry-text.ts`, daemon error texts in `tree/`, file names that carry retired role names; `docs/architecture.md`, `docs/protocol.md`, `docs/prd.md`, `docs/design/manager-hierarchy.md`, `README.md`, `AGENTS.md`; a repository check that fails on the retired role names and on master/slave terms outside `docs/adr/`.
    - Depends on: 22, 26.
    - Checks: the repository check passes and fails on a planted term; prompt snapshots name only each role's tools.
28. **Process registry: daemon side (D2).**
    - Scope: a registry that samples the processes carrying each session's `FLUX_SESSION` in their environment, plus the agent's live descendants (owner session, pid, command line, start time), through one portable `ps` call per interval, on macOS and Linux; a store keyed by pid and start time that keeps members after the agent exits; stop-on-archive and stop-on-delete in `session-lifecycle.ts` (SIGTERM, then SIGKILL after the close grace), not in `close-child.ts`, which also runs on interrupt, clear and restart; a `process` event and a `process.stop` RPC in `packages/protocol` and `docs/protocol.md`.
    - Depends on: 15. Built after the core slices (1 to 27).
    - Checks: against `ps` output captured from a real Claude session (a fixture, never hand-edited), a backgrounded job reparented to pid 1 in its own group is recorded, and no process of another session is; an interrupt, a clear and a restart stop no recorded process; archiving a session stops each live recorded process and leaves one already gone alone; a pid reused by a process with another start time is never signalled; `process.stop` for a pid not recorded under the named session is refused; a process that lacks the marker and is not a live descendant of the agent is not listed; the agent and its Flux MCP server are never listed.
29. **Process registry: PWA list (D2).**
    - Scope: a Processes section on the session page listing live processes (command, pid, age) from `process` events, with a stop button per row that calls `process.stop`.
    - Depends on: 28.
    - Checks: a started process appears and an exited one leaves the list; stop sends one RPC and the row goes when the process exits; the list is empty, not hidden, for a session with none; works on a 360 px phone.
30. **PWA resource meter (D3).**
    - Scope: a sampler in the PWA (event-loop lag by timer drift, DOM node count, daemon events per second, rendered message count, JS heap where `performance.memory` exists); a small meter in the header with amber and red; thresholds per signal in the PWA settings beside `ContextThresholds.vue`; a `pwa.sample` message to the daemon, which writes each sample to its process log, not the event log; protocol and `docs/protocol.md` updated.
    - Amended in the build: the thresholds are device-local, kept in the browser and edited under Settings › This device, not beside `ContextThresholds.vue` in the box's settings. What a page can bear depends on the device that shows it, and this needs no settings schema change.
    - Depends on: nothing.
    - Checks: injected samples over each threshold turn the meter amber, then red, and the worst signal wins; a hidden page takes no lag samples; a browser without `performance.memory` shows the heap as blank; changing a threshold takes effect without a reload; the daemon logs one line per sample and takes no other action; the sampler uses injected timers in tests.
31. **v2.0.0: old names fail helpfully, then release.**
    - Scope: a table of every removed tool name and its replacement; each harness lists the removed names as stubs whose only behaviour is the error (Resolved question 4); version bump to 2.0.0; release notes with the mapping; ADRs 0036, 0050, 0055, 0056 and 0058 marked "Superseded by 0063" in their status lines and in `docs/adr/README.md`.
    - Depends on: 1 to 30.
    - Checks: calling each removed name returns its one-line error naming the replacement and does nothing else; the stub descriptions say "removed"; a v1.x PWA still syncs with a v2.0.0 daemon; the release notes list every name.
32. **Housekeeping (D1). Optional, last.**
    - Scope: worktree removal on archive once the branch is merged or the operator confirms; event-log prune and `VACUUM` on a schedule; confirm the single-daemon lock (`acquire-daemon-lock.ts`) covers every start path.
    - Depends on: 28 (both act on archive); build only if time allows after 31.
    - Checks: archiving a merged session removes its worktree and keeps its log; a dirty worktree is never removed; prune keeps every live session's events; a second daemon on the same home exits with a clear message.
    - Amended in the build: merged means every PR the session published reads as merged on the box (the poller's last read), at least one, with HEAD at a merged PR's head or held by a remote or another branch, the session's own not counted (gitignored files go with the worktree, as on a delete); the operator's confirmation is the existing delete (`removeWorktree`). The branch is kept and the session stays under Archived; an unarchive (the operator's Reopen, a Lead's revive) re-creates the worktree at the same path from that branch, or from `origin/<branch>` when the box's is gone, and is refused with `not_found` when neither is there, so the archive stays reversible (ADR 0025 § 3, amended). The prune takes only the events of sessions the operator deleted, once each has been quiet for 8 days (past the Spend page's week); a live or archived session's log is never pruned. `VACUUM` runs only after a prune that deleted something, daily, the first pass a minute after the start. The lock was taken only at the start, after the database was opened and migrated; `flux daemon` now takes it before anything opens the data directory, and `flux devices` still opens it beside a running daemon.

## Resolved questions

The first draft left these open. Each takes the answer that draft recommended, adopted as a default the operator may override.

1. **Can the operator open a Lead or a Builder with no parent?** Resolved: yes for a standalone session that opens nothing (it is top-level and gets `flux_choices`, `flux_push` and `flux_pr`); no for a parentless Lead. Leads exist only under the Director, so the depth rule stays exact and the caps mean one thing.
2. **What does `needs: operator` do now that nothing below the top pages?** Resolved: keep the value. It wakes the manager with the need marked as the operator's; the Lead passes it up to the Director, and the Director asks the operator in its reply, or with `flux_push` if it is urgent.
3. **Are 150k, 200k and the grace count fixed or settings?** Resolved: 150k and 200k are settings, defaulting to those values and shown beside the existing context marks; the grace count is fixed at 5 tool calls. Different models have different windows, and one more knob for the grace count buys nothing.
4. **How can an old tool name return an error if the tool is not listed?** The harness rejects an unlisted name before Flux sees the call. Resolved: list the removed names as stubs through v2.0.x, each described in one line as "Removed in 2.0: use X", and drop the stubs in 2.1. They do no work, so they are not aliases. The cost is a few hundred tokens of tool list per session for one minor line.
5. **Does `flux_push` bypass quiet hours?** Resolved: no. Quiet hours and the 5-minute pacing still apply; a held push shows as a box notice when quiet hours end. A per-push bypass would get used for everything.
6. **Where do the stop line values come from?** Resolved: a per-account display setting on the Spend page, a percentage of the weekly window, blank by default. A blank stop line draws no marker.
7. **Where does a session with no Lead go on the Spend page?** Resolved: the Director gets its own row at the top of the session list, and parentless standalone sessions share an "Unmanaged" group below the Leads.
8. **How is "the session that wrote a file" known in the shared folder?** Resolved: from the session's own write events (Write and Edit tool calls whose path is inside the root). A file written another way (a shell command, or by hand) shows no writer. No filesystem watcher, so it works the same on every OS.
9. **What exactly is "a deleted session" in the archive?** Resolved: a session whose delete has run is never listed. An archived session whose worktree is gone is still listed while its log can be deleted, because that is something the operator can do, and disappears once deleted.
10. **Are the manager-tool merges confirmed?** The decisions settled the removals and the clean break, not the exact shapes of `flux_open`, `flux_send`, `flux_read` and `flux_update`. Resolved: confirmed as in § 2. They are what the stub errors in slice 31 point to, so they must be fixed before that slice.
11. **Does the Builder keep `flux_pr`?** Resolved: yes. A Builder is the session that opens PRs, and the subscription is what stops it stalling.
