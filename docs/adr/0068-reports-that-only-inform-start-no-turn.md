# 0068: Reports that only inform start no turn, and each report is given once

Status: accepted, 2026-12-30. Changes 6-director, sections 1 to 3, and what 4-session-life says of the queue.

## Context

6-director took the wake rules over from V2. A team ran on those for months, and they had three faults.

- A report that asked for nothing still started a turn of the manager, after 60 minutes at the latest. Most turns of a manager read "all is well" and cost as much as any other.
- A later report could stand in for an earlier one, so a question was lost behind a "still working". After a long absence, reports beyond the first 20 counted as given though the manager saw only their number.
- Reports came in the same turn as the operator's words. The answer was then about the reports, and the operator asked again.

V2 also stopped waking a manager after a number of wakes without the operator. That held back the questions together with the noise.

In the queue, `from: 'flux'` meant "carry on" wherever it was read. A wake or news of a pull request would have gone before the operator's message, and been dropped by it.

## Decision

1. **A report that only informs starts no turn.** That is `progress` with needs `none`. It goes along with the next wake or order. A session at rest for 30 minutes with something not given, or still without an answer, wakes its manager once.
2. **Each report is given once, and none replaces another.** It counts as given only if a `given` item names it. Those that need somebody come first and in full, of the others 20 at a time, and what does not fit waits. "Up to and including" is only for a Director that is new to its Leads.
3. **Wakes are spaced, never stopped.** They are 2 minutes apart, and 5 once there were 10 in the last hour. The longer pause never holds back a `question`, a `blocked` or a report with needs `operator`.
4. **Reports are never in the operator's turn.** That turn gets one line that says how many wait.
5. **An order can be only to be known.** It starts no turn, and goes in front of the next message that does.
6. **A queue item from Flux says what it is.** One without that is from before, and means "carry on" as it did. One of a kind that the reader does not know is a message like any other.
7. **Pi may be a Builder only, for now.** Which kind of agent may hold which role is in one place in the code, which all else asks, and in no record or message. Pi as a Lead or the Director needs a trial of its own first.
8. **What the operator stopped is not started again by routine.** Its manager is told without a wake. An order still works.

## Consequences

1. A manager can know of progress late. It can read its team at any time.
2. The log says of every report whether it was given and by what, so nothing has to be counted beside it.
3. A box that does not know "only to be known" would start a turn for such an order. So the order names the feature, and that box refuses it.
4. Without a stop after so many wakes, a team that goes round in circles costs money until somebody looks. The spacing limits that, and so does the rule that three failed turns in a row for the same reason go to the operator.
