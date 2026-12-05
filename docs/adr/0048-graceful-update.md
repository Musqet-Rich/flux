# 0048: A self-update waits for busy sessions, warns them first, and tells them after

Status: accepted, 2026-12-05. Amends ADR 0022 § 3 (the swap no longer follows the verify at once) and § 5 (a `draining` phase), and extends the self-update marker of ADR 0042 §§ 12, 20.

## Context

On 2026-12-05 the operator updated a box to 1.5.0 from Settings while sessions were working. The daemon swapped and restarted at once (ADR 0022 § 3), and the bounded shutdown (ADR 0017) stopped every agent. One session lost its in-flight Claude builder subagents and their uncommitted edits; another lost its background tasks and timers. The only trace either agent got was a harness line such as "process ended with a background task open". Nothing told them an update had happened, what had been stopped, or that they could resume.

## Decision

1. **Wait for busy sessions between the verify and the swap.** `apply-update` fetches and verifies as before, then waits (`drain-sessions.ts`), then swaps, stops and exits. Waiting after the verify means a release that fails it never warns anyone. Waiting before the swap means no agent spawned during the wait runs a newer `flux-mcp.mjs` than the daemon serving it. A session is **busy** while a turn runs, or while it has a background task open that still counts under ADR 0042 § 19's rule (`open-tasks.ts`: not once the session has been otherwise idle for 30 minutes, so a dev server cannot hold an update back). A session's state and open tasks come from the logged events (`update/session-activity.ts`), held in memory, with every agent exit clearing that session's tasks.

2. **Warn each busy session once, as the box.** The warning names both versions and the time left, and asks the agent to get to a safe point and commit or save its work. It is an ordinary write from the daemon: logged as `msg.user`, sent with `from: 'other'`, so its turn's provenance is `self`. It counts as no operator message and routes nothing to managers (ADR 0042 § 4). A nudge sequence holds it like any other write. A session waiting on a `flux_ask` is not written to, since the write would set it back to `running` under the open ask; it is warned when it leaves the ask, if it is still busy then. A session that becomes busy during the wait is warned too. Idle sessions are not messaged.

3. **The wait ends** when no session is busy, when the cap runs out (`drainCapMs`, 10 minutes), or when the operator says now. With nobody busy the update goes ahead at once, as before.

4. **Devices see the wait.** `update.progress` gains the phase `draining`, with optional `target`, `busy` (how many sessions) and `until` (when the update goes ahead regardless). It is sent when the busy count changes and every 30 seconds, so a device that connects during the wait learns of it. Settings shows the count and the time, with **Update now**, which calls `daemon.update { version, now: true }`. Only one update runs at a time: another `daemon.update` while one is under way changes nothing, except `now` during the wait.

5. **The marker names what the restart stopped.** As it stops, the daemon writes the self-update marker as JSON with `from`, `to`, and each session it stops: running, asking, with a task open (foreground or background, lapsed or not, each with its description and agent type), or warned. The marker is written beside its path and renamed over it. ADR 0042's rules for the marker stand: honoured for 5 minutes, consumed by the first start, and still the signal that held writes are delivered and deliveries not paused. A bare ISO time (a marker from 1.5.0 or earlier) is still a self-update, with no sessions named.

6. **Tell each stopped session after the restart.** Once the new daemon listens, each session the marker names, unless archived since, is sent one `self` write: the versions, the tasks and subagents that were stopped (or that none was open), a line to re-arm timers and scheduled wake-ups (which Flux cannot see), a line that its `flux_ask` was cancelled when it was asking, and a line to check its work is saved and carry on. The text is built by `updateTexts.restarted`, which takes an optional extra section for a later "what's new" note.

## Consequences

- An update can take up to 10 minutes longer. The operator can cut the wait short, and sees why it is waiting.
- Work in flight still stops at the cap. The agent has been warned, and is told afterwards what was stopped. A subagent's or a background shell's partial output is still lost; this decision gives the agent a chance to commit, not a way to keep the process alive.
- Each warned or stopped session spends one turn on the warning and one on the message after the restart, both `self` turns.
- Timers and scheduled wake-ups that are not task events are invisible to the box. The message says so, instead of listing them.
- An update that fails after the wait (`disk_error`) leaves its warnings unanswered: the sessions are not told the update did not happen. Rare enough to leave.
- A device built before this drops the `draining` frame (its guard refuses the phase), and shows the last phase it saw until the reconnect. A daemon built before this never sends it, and ignores `now`. Both changes are additive, so `protocol` stays 2.
