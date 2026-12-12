# 0061: The agent chooses when the phone rings

Status: accepted, 2026-12-12. Amends ADR 0060 §§ 1.2, 2, 3.3 and 5. Asked for by the operator, who accepted the draft as written: a limit of one plain push per 5 minutes per session (§ 1.4), and the box's own notices still push themselves, because a crashed or stuck agent cannot choose (§ 2.2). § 2.2 was extended during the build, at the operator's request, to count two of the field marshal's wake-turn notices as box notices: "everything has stopped", and a waking turn that ends with no report and no question.

## Context

ADR 0060 § 2 holds a "needs you" push while the operator is active: a device wrote, the PWA was in the foreground, or a script used the control socket, all within `activeWindowMinutes`. While active, the push waits `pushDelayMinutes` (15) and a reminder follows an hour after arrival.

In use this guesses wrong. A PWA tab left open on a laptop, even a focused one, says nothing about whether the operator is reading it. A manager waited ten minutes on a reply while the tab sat open and the operator was elsewhere; the phone stayed quiet because the box counted the open tab as "here". No signal the box can see tells it reliably that the operator is present.

The agent that needs the answer is better placed to judge. It knows whether the item is a showstopper and how long it has waited with no response. So the decision to ring moves from the box to the notifying agent, usually a manager.

## Decision

### 1. An explicit push on `flux_notify`

1. `flux_notify` gains an optional `push: boolean`. With `push: true` the notify is pushed to the phone at once, on any level. Without it, a notify goes to the feed only, however it is classed.
2. `urgent: true` (ADR 0060 § 4) stays as it is: pushed at once even in quiet hours or a mute, one per session per 10 minutes, a further one demoted. `urgent` implies `push`.
3. `push: true` without `urgent` respects quiet hours and a mute: a push that falls due inside them waits until they end and then goes once (ADR 0060 § 3.1, unchanged).
4. Each session gets one plain push per 5 minutes; a further `push: true` in that time goes to the feed only, marked as not pushed. This stops a looping agent ringing the phone; it is separate from the urgent limit.
5. `notifyOnAsk` becomes the switch for agent-chosen pushes as a whole. Turning it off stops every `push: true`, but never urgent.

### 2. What the box no longer pushes by itself

1. An `ask`, a `blocked` notify, a `done` or `info` whose `needs:` is not `none`, and an ADR 0049 reply ending on a question are still classed "needs you" (ADR 0060 § 1.2): the feed and the app highlight them, and the cancel paths still clear "needs you". They are no longer pushed unless the notify carries `push: true`.
2. The box's own notices (ADR 0042's escalations, the restart notice, the storm and rate-limit notices, the field marshal's "everything has stopped" when a wake turn leaves the whole tree quiet, and its reply tail when a wake turn on a waking entry ends with no report and no question and was not paused to compact) have no agent to choose. They keep pushing at once, under `notifyOnAsk`, quiet hours and a mute, with no reminder. This is the one place the box still decides, because these are what the box sends when the agent itself is not answering. The two field marshal notices mark a turn's end, so when the agent already pushed in that turn (`push: true` or urgent) they go to the feed only and do not ring.

### 3. The 15-minute wait and the hour reminder are removed

1. `pushDelayMinutes` and the active-operator hold (ADR 0060 § 2.1 and § 2.3) are removed. A push goes when the agent asks for it, or when quiet hours or a mute end.
2. The hour reminder (ADR 0060 § 2.4) is removed. If an agent still needs an answer, it notifies again with `push: true`; the per-session limit (§ 1.4) bounds how often.
3. `push_pending` stays, for pushes held by quiet hours or a mute. The cancel paths (ADR 0060 § 2.5) still drop a held push once the operator answers, writes to the session, opens it or archives it.

### 4. Presence and settings

1. `activeWindowMinutes` and `pushDelayMinutes` are no longer read. The protocol keeps both as optional fields, so an older PWA that sends them is not refused, and `docs/protocol.md` marks them unused. The settings screen does not show them.
2. `presence.set`'s `visible` (ADR 0060 § 5) is no longer read and the PWA stops sending it. The field stays optional on the wire for the same reason.
3. Device writes and control-socket use stop counting as activity. Only the cancel paths use them.

### 5. Agent guidance

The Flux prompt (`flux-prompt.ts`) tells each agent: a blocked report goes to the feed; when it is a showstopper and there has been no response, notify again with `push: true`; keep `urgent` for something that cannot wait for quiet hours to end, such as a production outage. A manager decides for the sessions under it; a top-level session with no manager decides for itself.

## Consequences

- The phone rings when an agent says it must, not when the box guesses the operator is away. An open tab no longer silences it.
- **A first blocked report no longer rings.** An agent that forgets `push: true` leaves the operator to find it in the feed. The prompt text is the guard; misuse shows up in the feed.
- **Quiet hours and the limit:** a `push: true` inside quiet hours or a mute, within 5 minutes of the session's last ring, goes to the feed only and does not ring later, when they end.
- **Older agents:** a harness or prompt that does not know `push` never pushes a blocked report. On an upgraded box that is the intended default.
- **Less code:** the activity tracking, the hold, the reminder step and the presence `visible` handling go. The scheduler keeps only the quiet-hours and mute deferral.
- **Mixed versions:** an older box ignores `push` (its guard accepts extra fields) and keeps ADR 0060's timing; an older PWA's `visible` and window settings are accepted and ignored.
- **Build:** two PRs: (1) protocol (`push`, the unused-field notes, `docs/protocol.md`) and the daemon (the push path, the limit, the scheduler cut back, the prompt text); (2) the PWA (drop the window fields and `visible`, and show "pushed" or "not pushed" on a notify in the feed).
