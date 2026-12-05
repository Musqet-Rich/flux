# 0057: "Needs you" clears on an operator message mid-turn and on the field marshal's quiet info

Status: accepted, 2026-12-05. Amends ADR 0042 § 17 ("When 'needs you' clears"). Raised by the field marshal (friction Mac 7, Mac 8).

## Context

ADR 0042 § 17 latches a session's "needs you" when something reached the operator (a `blocked`, a field-marshal `done` whose `needs:` is not `none`, an escalation, a crash) and clears it on the session's next turn with `operator` provenance, its next `done` or `blocked`, a routed session's next send from its manager, and a crash's next `running`. Two cases left the chip lit after the need had gone:

1. The field marshal reports progress with `info` and `needs: none` once it has dealt with what it asked for, but only a `done` or `blocked` moved the latch, so the chip stayed on through a long campaign.
2. The operator's message to a session that is still running joins its turn: no `turn.started` is logged, so the operator answering what the session needed left the chip lit until the next turn.

## Decision

1. **A field marshal's `info` whose `needs:` is exactly `none` clears its "needs you".** An unparseable `info`, or one with any other `needs:`, moves nothing, as before. Only the field marshal: a routed session's notifies latch nothing, and a flat session's `info` is free text. An escalated ask still open keeps the "needs you" it set; answering the ask clears it, as before.
2. **The operator's message clears "needs you" when it is sent, mid-turn included.** The send handler tells the attention tracker after the write is accepted; it clears the latch, and the crash's marker with it, exactly as an `operator` turn would. An escalated ask still open keeps its own "needs you". A held write (a nudge sequence, ADR 0042 § 20) counts as sent: the operator has answered.
3. **Unchanged:** what sets the latch, the chain gate (with it closed nothing is written), and the other ways it clears.

## Consequences

- The chip no longer stays lit after the operator replied to a running session, or after the field marshal said it needs nothing.
- A field marshal that says `needs: none` in an `info` while something is still outstanding clears the chip; the next report that needs the operator sets it again.
