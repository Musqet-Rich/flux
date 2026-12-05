# 0047: Pure progress is digest from any turn

Status: accepted, 2026-12-05. Amends ADR 0042 § 6 (docs/design/manager-hierarchy.md § 6). Approved by the operator on 2026-12-05, from the field marshals' feedback.

## Context

ADR 0042 § 6 made a report with `needs: none` digest only in two cases: a `done` from a `batch` send, and a `done` or passing `info` from a `wake` turn (a general's progress). Every other `info` counted as a `stopped` (idle without a `done` or `blocked`), and every `stopped` woke the manager. So a captain under an `each` send that ended a turn with `status: still running, waiting on CI / needs: none / next: merge when green` woke its manager. On 2026-12-05 four such pure-progress wakes each cost the field marshal a full turn, to read that nothing had happened.

The wake was never the only safety net. A captain that goes quiet with nothing queued raises `idle` (§ 22 R4), waking from an `each` send; a manager that stalls its campaign gets a waking `stopped` from late completion (§ 6). Both already cover a session that stops for good.

## Decision

1. **A parseable `info` with exactly `needs: none` is digest, from any turn**, whatever `report` mode sent the work (`classify-turn.ts`). It is entered as `info`, not `stopped`, and rides along with the manager's next delivery; from a `batch` send it flushes with its batch, and from a `wake` turn it stays a general's progress, as before.
2. **Everything else is unchanged.** A `done` from an `each` send, a `blocked`, any `needs:` other than `none`, a new trailing question, an ask, a crash, a restart, a missing or unparseable report, structural completion and the batch rules all wake as § 6 says. A busy manager's passing `info` on a turn that is not a `wake` still routes nothing.
3. **The safety nets carry the stop.** A captain whose progress turn leaves it quiet (no open task, hold or unconsumed write) still has the turn's entry flagged `idle`, which wakes from an `each` send; one kept busy by a background watch raises `idle` once it goes quiet (30 minutes at most with the task open, § 19). A stalled manager still gets late completion's waking `stopped`.

## Consequences

- A captain waiting on CI with a watch open costs its manager nothing until the watch ends and the captain reports `done`, `blocked` or a question, or goes idle.
- A manager learns of progress only when something else wakes it. Agents that want their manager to act must say so in `needs:` or send `done`/`blocked`, which the report line already tells them.
- A captain's `stopped` now means a turn with no parseable report (or only repeated questions). A `chain` manager's progress turn that stalls its campaign, a turn cut short by a nudge sequence's limit, and late completion still produce a waking `stopped`, as before. The chain prompt's wake list says progress is digest.
- Within the `info` rank the latest notify still decides, so a turn whose last `info` is a parseable `needs: none` is digest even if an earlier one in it was unparseable; the latest report is the session's status.
- A turn holding a § 19 repeat and later progress is digest (it was a waking `info`): the parent already holds the question.
