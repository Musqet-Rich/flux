# 0060: Quiet pushes

Status: accepted, 2026-12-12; §§ 1.2, 2, 3.3 and 5 amended by ADR 0061 (the agent chooses when the phone rings). Amends ADR 0042 § 13 (the single judge), §§ 10–11 (escalation pushes), § 20 (the context-red push), § 22 (a routed child's pushes are muted: a first urgent from a routed child still rings, § 4), ADR 0049 (the reply as an idle push) and `architecture.md` § Notifications. Asked for by the operator: too many pushes reach the phone. The operator settled the draft's two open questions: a "needs you" item that arrives while the operator is not active is pushed at once (§ 2.2), and context housekeeping is never pushed (§ 1).

## Context

The box pushes at once on every `ask`, every `done` and `blocked` notify, every idle after a run (ADR 0049's reply included), every escalation and every red context crossing, gated only by the three toggles `notifyOnAsk`, `notifyOnDone` and `notifyOnIdle`. So the phone rings for progress the operator will read in the feed anyway, and rings while the operator is already at the PWA or the box. Nothing can mark something as truly urgent, and nothing can silence the phone for a while.

What the operator should be woken for is narrower: something that needs them, which they have not seen. And there are rare things, such as a production alert, that should always ring.

## Decision

### 1. Three classes of event

1. **Progress:** an `info` or `done` notify, an idle after a run (the ADR 0049 reply when it is not a question), and context housekeeping: a red context crossing (ADR 0042 § 20), a `context-high` entry however it reaches the phone (escalated, or as `context-red` when routing goes off), and a compaction. It goes to the feed only. Context housekeeping is never pushed; the rest only when the operator turns `notifyOnDone` or `notifyOnIdle` on (§ 3).
2. **Needs you:** an `ask`, a `blocked` notify, a `done` or `info` whose `needs:` is not `none` (ADR 0047's parse), an ADR 0049 reply that ends on a question, and an escalation (ADR 0042 §§ 10–11) other than a `context-high` one. It is pushed under § 2.
3. **Urgent:** a `blocked` notify that carries `urgent: true` (§ 4). It is pushed at once, always: during quiet hours, during a mute, and while the operator is active.

The live frame's `alert` stamp (ADR 0042 § 13) keeps marking classes 2 and 3, so the PWA still highlights them in the app. What changes is only when, and whether, a Web Push goes out. The notifier is still the single judge: it decides the class, and a new push scheduler (`create-push-schedule.ts`) decides the timing.

### 2. When a "needs you" item is pushed

1. **Active.** The operator is active when, in the last `activeWindowMinutes` (default 10), any of these happened:
   - a device sent a write (`agent.send`, an ask's answer, any RPC that acts on a session);
   - a device had the PWA in the foreground (`presence.set` with `visible: true`, § 5);
   - the operator acted through the box's control socket (`flux send`, `flux sessions` and the like).

   Flux sees no other terminal or desktop activity, and this ADR adds no OS-level idle probe: that would need a platform dependency.

2. **Inactive.** If the operator is not active when the item arrives, it is pushed at once, as today: the operator cannot have seen it.
3. **Active.** If the operator is active, the push is held and the item waits in the feed. If it is still unanswered and unseen `pushDelayMinutes` (default 15) after it arrived, it is pushed once.
4. **Reminder.** If it is still unanswered and unseen an hour after it arrived, it is pushed once more as a reminder. After that it is never pushed again.
5. **Cancelled.** A pending push or reminder is dropped when:
   - the item is answered: the ask is answered, or the operator writes to that session, the same moment ADR 0057 clears "needs you";
   - the item is seen: a device shows that session (`presence.set`) after the item arrived;
   - the session is archived.

The pending items are kept in a table (`push_pending`: session, item seq, class, due time, step), so a restart neither loses nor repeats a push. A push that falls due while the daemon is down goes out once at start, and its reminder, if still owed, follows an hour later.

### 3. Settings

These are new fields in the box's settings (ADR 0015). Every one is optional on the wire, with its default applied where it is read:

1. `quietHours: { from: 'HH:MM', to: 'HH:MM' } | null`, read in the box's local time zone (default `null`). Inside it only urgent is pushed. A "needs you" push that falls due in quiet hours waits until they end and then goes once; its reminder is counted from then.
2. `mutedUntil: string | null`, an ISO time (default `null`). The PWA's "Mute 2h" control sets it to now plus two hours, and "Unmute" clears it. While it holds, only urgent is pushed. A push that falls due under the mute is handled as in quiet hours.
3. `activeWindowMinutes` (default 10) and `pushDelayMinutes` (default 15), each 0 to 120. Setting both to 0 gives today's push-at-once behaviour for "needs you".
4. `notifyOnDone` and `notifyOnIdle` keep their meaning, but their default becomes off, so progress is never pushed. An install that saved `true` keeps it (see Consequences). `notifyOnAsk` gates class 2 as a whole. None of the three ever silences urgent.

### 4. Urgent: an optional flag on `blocked`

The `notify` payload gains `urgent?: true`. It is meaningful only with `level: 'blocked'`; on any other level the box drops it before logging. `flux_notify` gains an optional `urgent: boolean` parameter, described as "for something that cannot wait, such as a production outage: pushes even in quiet hours; never for routine blocks". This is not a new level: `isNotify` checks only `level` and `summary`, so an older PWA or daemon reads an urgent notify as a plain `blocked`, and a newer PWA reads an older box's `blocked` as not urgent.

To limit abuse, each session gets one urgent push per 10 minutes. Any further urgent push in that time is handled as "needs you", and the feed shows that it was demoted. A first urgent from a routed child bypasses ADR 0042 § 22's mute and rings the phone; a demoted one is muted like any routed `blocked`.

### 5. Foreground presence

`presence.set` gains an optional `visible: boolean`. The PWA sends it on every `visibilitychange` and with its 30-second refresh, and the box counts a `visible: true` as activity under § 2.1. An older PWA never sends it, so it counts as activity only through its writes. An older box ignores the field.

## Consequences

- The phone rings for what needs the operator and has not been seen, and for urgent alerts; progress stays in the feed.
- An item can reach the phone up to `pushDelayMinutes` later than today while the operator is active elsewhere. Setting both windows to 0 restores today's timing for anyone who prefers it.
- **Outside users** get the quiet behaviour by default. Every knob is a setting, and mixed versions degrade to "a plain blocked" and "today's timing", never to an error.
- **Saved `true` values:** an install that explicitly saved `notifyOnDone` or `notifyOnIdle` as `true` keeps getting progress pushes, because a saved value cannot be told apart from a default the PWA wrote back. The settings screen shows them under "Progress pushes (off by default)".
- **Agents could overuse `urgent`.** The tool text and the per-session limit bound the cost; misuse shows in the feed as demoted.
- **Delivery order:** ADR 0042's escalations and ADR 0049's reply push pass through the scheduler and the context-red push is dropped, so `create-notifier.ts` sends no push itself except urgent.
- **Build:** about three PRs:
  1. protocol and settings (the `urgent` flag, `visible`, the new settings fields, `docs/protocol.md`);
  2. the daemon scheduler, the activity tracking and the `push_pending` table;
  3. the PWA's settings, the "Mute 2h" control and its foreground presence.
