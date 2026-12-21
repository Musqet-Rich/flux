# 0056: A manager's /compact to a busy session is queued, not refused

Status: Superseded by 0063. Was accepted, 2026-12-05. Amends ADR 0042 § 20 ("Acted on by a manager"). Raised by the field marshal (friction F10).

## Context

ADR 0042 § 20 lets a manager compact a captain by sending `/compact`. It is accepted only while the target is `idle`, or `ended` and not `down`, with nothing waiting for a turn and no nudge sequence under way, and refused with `conflict` otherwise. A captain is busy most of the time a manager thinks to compact it, so the manager had to wait for the session to go idle (a `flux_session_wait`, then a second send) or poll. Either costs the manager turns, and the moment it wanted is often lost: by the time it resends, a new write has started another turn.

## Decision

1. **A busy refusal keeps the `/compact`.** When the supervisor refuses a manager's `/compact` only because the session is busy (running, a write still waiting for a turn, or a sequence under way), the manager layer keeps it and the send returns `{ queued: 'compact' }`. `flux_session_send` says it is queued and need not be resent; `flux_session_broadcast` counts it as held, its line saying it is queued. The send is audited once, as it is queued.
2. **One per session, the latest wins.** A later `/compact` to the same session, from any manager, replaces the kept one's text and sender. A `/compact` that runs at once lets go of any kept one.
3. **It runs at the session's next quiet moment.** The kept `/compact` is tried as the session's state changes and when its supervisor lets go of writes no turn took (the waits' `settled`), and every 15 seconds besides, since a nudge sequence can end after the idle that would have let it run. Each try is the same `managerCompact` as a direct send, judged by the same rules, so it runs only when the session is idle or ended with nothing waiting and no sequence under way; a busy refusal keeps it for the next try and logs nothing. While the operator holds the session (ADR 0042 § 5) it is not tried, and is kept. A `/compact` that replaces one whose try is still running is kept even if that try sends the older one.
4. **Dropped when it can never run, or should not.** An archive, a clear, a restart and the operator's interrupt drop it (each before it closes or stops the agent, so the close cannot wake it), as does the daemon's stop; so does its manager being archived or no longer a manager, or the session leaving that manager's reach (ADR 0042 § 2), and any refusal other than busy (the session went down, or can no longer run a compaction step), logged on the daemon's console. The manager learns of a drop as it learns of a failed compaction: `compactedAt` does not move.
5. **In memory only.** A daemon restart forgets a kept `/compact`, as it forgets a `flux_session_wait`; the manager sends it again if it still wants it.
6. **Unchanged:** the harness check (Claude only) and the `down` check before anything is kept, the compaction step itself, and the operator's `/compact`, which stays an ordinary send.

## Consequences

- A manager sends `/compact` once and moves on; it no longer needs a wait and a second send.
- A kept `/compact` can run later than the manager expects, after one or more turns the session had already been given. That is the point: it never cuts into them.
- Nothing pushes when a kept `/compact` is dropped. A manager that cares reads `compactedAt`, as it already must for a compaction that fails.
- A try while the session is busy logs and sends nothing; it reads the session's rows and asks its supervisor, which for a session with no live agent may also check the worktree's head.
