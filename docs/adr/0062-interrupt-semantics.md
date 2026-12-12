# 0062: An interrupt always stops the turn it was sent to

Status: accepted, 2026-12-12. Amends ADR 0016 § 5 (Claude's interrupt) and ADR 0027 § 3 (opencode's `onExit` and interrupt signals). Asked for by the operator after an audit of the harness traps (architecture.md § Harness traps); the operator accepted the draft as written.

## Context

An audit of how each harness handles the operator's interrupt found three gaps.

1. **A stop sent too early is a coin toss.** Between a write that starts a turn and that turn's first line, the harness may not have read the write yet. Stopped then, it loses the message. Stopped a moment later, it keeps it. The operator cannot tell which happened.
2. **SIGTERM alone does not stop Claude.** ADR 0016 § 5 interrupts Claude with SIGTERM. An agent blocked inside a `flux_ask` the daemon holds ignores it, so the "stopped" session keeps running.
3. **An interrupted opencode run left the session running for ever.** ADR 0027 § 3 fires `onExit` only on `close()`. An interrupted run never reaches its stop step, so no line ends the turn and no exit is reported. Main already reports crashed runs as exits (architecture.md), so the wrapper is no longer "alive across turns" in every case.

## Decision

1. **A stop sent before the turn opens waits for it.** If the operator interrupts after a write but before the turn's first line, the stop is held until that line arrives, then sent. For Claude, which echoes a write as it reads it (`--replay-user-messages`), a stop held for a write it echoes ends at that echo instead, even once a turn has opened: a turn Claude started itself may open again or end while the write is still unread. Claude echoes no slash command (`/compact`, `/model`, a skill), and Flux matches no write that carried images; a stop held for one of those ends at the turn's opening line, as on every other harness, and once the turn is open an interrupt stops at once. The write is therefore always in the history of the turn that was stopped.
   1. The hold lasts at most 10 seconds. If the turn has not opened by then, the stop goes anyway.
   2. A second interrupt during the hold sends the stop at once.
   3. A stop sent early, by the second interrupt or the timeout, is sent again when the turn opens. A harness that ignores a stop before it starts streaming (pi's `abort`) would otherwise run the turn unstopped. A stop waiting for Claude's echo is not resent on open: once sent, it ends Claude's process.
   4. The held stop belongs to the write it was sent after, and is dropped if the agent exits first, so it never reaches the agent spawned for the next message. A stop waiting for an echo stays until that write's echo, whatever turns open or end, or writes follow, before it. If Claude folds the write into a turn already running, the echo comes inside that turn and the stop ends it, the write with it. Echoes carry only text, so the first echo of the write's text after the hold releases it; Claude reads writes in order, so that is the held write's unless Claude never echoed it. For the same reason the echo of any write sent after the held one releases it too, so a held write whose echo never comes does not leave the stop to fire on a later turn at the grace's end. A stop waiting for a turn to open cannot tell which turn read the write, so it is dropped when a turn ends before opening or a write starts a new turn. A stop dropped before it was ever sent, by any of these or by the agent's exit, leaves no interrupt behind, and that exit, or the next, counts as a crash.
2. **Claude: SIGTERM, then SIGKILL of the process group.** An interrupt starts at SIGTERM (no stdin EOF stage, which would let the turn run on to its end) and, if the agent is still alive after the close grace (1.5 s, ADR 0017), sends SIGKILL to its process group. This supersedes "SIGTERM for Claude" in ADR 0016 § 5. The session resumes from Claude's own session file on the next message, as after any exit.
3. **opencode: an interrupt ends the wrapper.** Interrupting kills the current run with SIGTERM, then SIGKILL of its group (no SIGINT stage), drops any queued turns and fires `onExit`. The next message spawns a new wrapper that continues the stored `ses_…` id. This supersedes ADR 0027 § 3's "`onExit` fires only on `close()`" and its SIGINT→SIGTERM→SIGKILL wording. A run that completes still does not fire `onExit`.
4. **pi's mechanism is unchanged.** Its interrupt stays the in-band `abort` (ADR 0016 § 5), and the process stays for the next prompt. § 1 governs when that `abort` is sent, as for every harness.

## Consequences

1. A stop can now take up to 10 seconds to act, in the narrow window before a turn opens or, for a write Claude echoes, before Claude reads it. The operator sees the session still running for that time.
2. SIGKILL can cut off whatever Claude or an opencode run was writing. ADR 0017 already accepts this for shutdown; the agent resumes from its own session file.
3. Claude and opencode now behave alike on interrupt: the process ends and the next message resumes it. Only pi keeps its process.
4. Not covered here, listed in architecture.md § Harness traps: an interrupt on an idle Claude session, Claude resuming a session id that no longer exists, and a watchdog for a harness that goes silent mid-turn.
