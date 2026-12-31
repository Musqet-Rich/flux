# The design of V3

Six documents settle how V3 works. Each thing is defined in one of them, and the others refer to it by document and section: "3-security, 2.4". Where one of them and `architecture.md` differ, the document wins.

| Document                                           | Defines                                                                                                                                                |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [1. The shared log](1-log.md)                      | the entry and its order, every kind of entry, "newest wins", holes, copying between boxes, what the app loads, restore, deleting, joining              |
| [2. Messages and versions](2-messages-versions.md) | what is frozen at 3.0, the relay's messages, frames, requests, commands, features and unknown things, updating                                         |
| [3. Security](3-security.md)                       | members and keys, member records, the encrypted channel, pairing, removal, what a limited member is held to, visuals, notifications, the demo          |
| [4. Session life](4-session-life.md)               | what a session's entries hold, its states, who owns it, turns, steer and queue, stop, worktrees, moving and taking over, **every setting**, compacting |
| [5. Accounts](5-accounts.md)                       | accounts on each box, current and next, running out and going back, usage and spend, which sign-in is used                                             |
| [6. The Director and its team](6-director.md)      | roles, the agent's tools, orders, reports and wakes, what happens while the Director's box sleeps                                                      |

## Reading them

- **Settled.** Changing one takes an ADR, and the change to the document in the same pull request. One that turns out not to work is a reason to stop and say so.
- **Frozen.** The eleven points in document 2, section 2.1 cannot change after 3.0. Everything else may be added to, by the rule in its section 2.6.
- **Not built yet.** What the code does not do stands under these words, with the stage that builds it if one is planned: 5 other boxes, moving, taking over and limited members, 6 accounts, limits and prices, 7 visuals and themes. Search for "not built" to find them all.
- **Marks.** Each document says at its top what its marks mean. P1, P2 and so on number the tests done during the design. Their scripts and notes are not in this repository.
- **[V2]** and V2's ADRs, up to 0064, are about the code on the `main` branch.
