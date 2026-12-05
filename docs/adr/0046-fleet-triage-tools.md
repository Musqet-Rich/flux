# 0046: Fleet triage for managers: a session wait, each session's last report, a read that shows the turn in flight, and list filters

Status: accepted, 2026-12-05.

## Context

The field marshals have run the fleet through the ADR 0025 manager tools for a week, and they reported four problems.

- A manager waiting for a worker to finish its turn has no wait. It polls `flux_session_read` on sleep timers, which costs a turn per poll and reacts late. `flux_pr_wait` (ADR 0045) already does the same job for a PR.
- To triage the fleet, a manager reads each session in turn. The Stop hook already makes routed sessions end their turns with a `status / needs / next` report through `flux_notify` (ADR 0042 § 19), but `flux_sessions_list` doesn't show it. The `last_status` column the tree rows use (§ 17) keeps only the `status:` line of a parseable report, with no kind.
- Right after a send, `flux_session_read` said "no recent activity" and showed the previous answer while the worker was already on the new message. The digest has no line for the session's state or for a write that is held or queued, and it skips the nudge and compact turns (§ 20), so a held send left nothing on screen.
- `flux_sessions_list` returns every unarchived session on the box, about 100 of them across projects, most of them idle.

## Decision

1. **`flux_session_wait(target, until, timeoutMinutes)`**, a manager tool. It has the same reach as `flux_session_read` (chain-scope.ts `read`) and blocks the turn like `flux_pr_wait`: a minute to 60 minutes, 10 by default, and an MCP cancel ends it. It costs nothing while it waits: it listens to the target's events in the daemon and doesn't poll. `until` is one of these:
   - `idle`: the turn has ended and no write is held or queued for the session.
   - `question`: the session has an open ask.
   - `done` or `blocked`: a report of that kind (point 2) is logged after the wait began.

   A wait also returns early when what it is waiting for can't happen until someone acts: the session goes idle (for `question`, `done` and `blocked`), an ask opens (for anything but `question`), or the session ends or is archived. A blocked report ends a `done` wait, and a done report ends a `blocked` wait. If the target is already idle with nothing pending when the call starts, the wait returns at once. This covers a worker that finished before the manager called. In every case the result says whether the wait was met, ended early or timed out, then gives the target's state and its last report, so the manager needs no read to act on it. A write the manager has just sent counts as pending from the moment `flux_session_send` returns, so an `idle` wait called straight after a send waits for that turn to end.

2. **Each session's last report is kept, with a kind.** Kinds are `done`, `blocked`, `question` and `progress`. It comes from the session's own top-level events: a `notify` at level `done` or `blocked` becomes that kind, any other `notify` becomes `progress`, and an `ask` becomes `question`. The summary is the report's `status:` line when it parses (routing/parse-report.ts). Otherwise it is the first line of the summary or question, clipped to one line. It is persisted on the session row with its seq and time, for every session, chain or not, and it survives a restart. `flux_sessions_list` shows it on each session's line, for example `last: done 12m ago: PR #210 merged`. `last_status` and the tree rows stay as they are, but `sessions.list` over the control socket no longer returns `lastStatus`: the last report replaces it there.

3. **`flux_session_read` shows the turn in flight.** The digest opens with the target's state and what the session is doing. When it is working, the line says which write it is on (seq, sender, when delivered). When it is on a nudge sequence's notes or compaction step, which flux sends with no write of its own, the line names that step. It also names any write held while the session compacts, queued behind the turn, or waiting for a turn when none runs. A digest with no events left says what state the session is in, not "no recent activity". While a turn runs, the last assistant message is labelled as coming before the turn's first write when that write is newer. Otherwise a newer message that was not dropped or skipped is noted as having come after it.

4. **`flux_sessions_list` takes a scope and filters, and its default scope is narrower.** The scope says which sessions the list is about. By default it is the caller's children: the sessions whose opener is the caller, as `flux_session_broadcast` reads them, and the sessions whose `parent` is the caller, for every caller. Both count because an archive cascade or putting a new general over a captain re-parents the session without changing its opener, and the heir's list must still show it. `children: true` names that default scope explicitly. `all: true` makes the scope the whole fleet. Asking for both is refused, since they contradict each other. A `chain` manager's reach (ADR 0042 § 2) bounds either scope. The filters only narrow within the scope and never widen it: `repo` (a repository name or path, matched as `flux_session_open` matches it) and `state` (one state or a list), combined with AND. So `state: running` lists the caller's running children, and `all: true, state: running` lists every running session. Archived sessions are out by default; before this, the list returned them. `all: true` brings them back, listed and marked `archived` on their line, and so does a `state` that names the pseudo-state `archived`, which an archived session matches whatever its stored state, and nothing else matches. The list ends with a line counting what the scope hid, the sessions `all: true` with the same filters would add, with the archived ones counted apart, and naming `all: true`; a session a filter left out is not counted. The default is narrower because a list that runs to 100 rows gets skimmed, and the sessions a manager is responsible for are its children. Nothing widens the list silently: a filter narrows, and a scope is chosen. The hidden count means nothing disappears silently either.

5. **None of this changes the wire protocol.** The new fields travel only over the daemon's control socket between `flux-mcp` and the daemon. The pi extension carries the floor tools, not the manager tools (create-mcp-config.ts), so it is unaffected.

## Consequences

- A manager can send, wait and act with no polling turns. It can triage the fleet with one list call and read only the sessions that need it.
- A manager that relied on the old fleet-wide default list now passes `all: true`. The help manual and the tool description say so.
- A session that never reports (a flat session with no Stop hook gate) shows no `last:` line. Its state is still shown.
- A box upgraded from before the report columns folds each session's newest top-level `notify` or `ask` from the log once, in database migration 003 (Follow-up: backfill and reach), so older sessions show their `last:` line without reporting again.
- A `question` whose ask is no longer open shows as `question (settled)`: an answer, a timeout or the session ending all settle it.
- The report kind is a rule over the notify level and the ask. A worker that sends `info` with `needs:` set reads as `progress`. Its needs are still in the summary, and § 19 still wakes its manager for it.

## Follow-up: a wait across a daemon restart (2026-12-05)

`flux_session_wait` is carried across a daemon restart as `flux_pr_wait` is (ADR 0045, Follow-up: a wait across a daemon restart): cut off, it reconnects and asks again with what is left of its timeout, or returns a plain result telling the manager to call it again when the daemon is not back in time. A re-issued wait carries `since`, when the first began (epoch ms, an optional field on the internal `session.wait` control request), so it reports the whole time waited and a `done` or `blocked` report logged since then still meets it: the target's last report (§ 2) survives the restart on its session row. Only that last report is kept, so one logged during the outage and followed by another report before the wait is re-issued is missed.

## Follow-up: backfill and reach (2026-12-05, #232)

1. **The last report is backfilled once.** Database migration 003 (`run-migrations.ts`) gives every session with no report its newest top-level `notify` or `ask`, folded by the same rule as § 2 (`attention/last-report.ts` `of`). It runs once per box, at the first start after the update, and never overwrites a report folded live.
2. **A general's refused `repo` filter names only what it can reach.** § 4's `repo` is resolved as the open resolves it, and a refusal used to list every repository on the box, past a general's chain reach. For a general (a `chain` manager with a parent, whose list is its descendants), a refusal now names only the repositories of its own session and the sessions its list covers, and a directory's listing stops at them. Resolving is unchanged: a real repository past the reach still resolves, and the filter then lists nothing, as it did before. That is not a leak worth closing, since `flux_session_open` resolves any repository under `reposDir` for a general too. The field marshal and plain managers list the whole fleet and keep the full list. `flux_session_open` is unchanged.
