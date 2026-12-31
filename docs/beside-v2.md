# V2 and V3 on one computer

Both can be installed for one person on one computer, and work in the same repo. Each has its own folder, port, service, worktrees and branches: [architecture.md](architecture.md#beside-v2) has the table. Starting, stopping, updating or removing one is meant to leave the other as it is.

`e2e/beside-v2.test.ts` runs the two side by side, with pretend agents: V2 2.0.4, and the V3 of this commit. V2's daemon is the published one, and its relay runs from the source of that version. The test lets each start, work, stop, crash and clear up, and V3 also erase a session. Each time it compares what belongs to the other, and what belongs to neither: files, branches, worktrees, processes, relay, answers, and what the agents have kept of their sessions. It does not try the two as services yet.

## What they still share

- **Your account on the computer.** An agent of either can do whatever you can, so also change the files of the other. Nothing between the two keeps an agent in.
- **git's own settings of a repo,** in `.git/config`, and its hooks. If an agent changes them, that holds for you and for the sessions of both.
- **The branches of a repo.** git lets one worktree at a time have a branch. If V2 has it, V3 leaves it alone and takes a name of its own beside it. If V3 has it, V2 says that it is in use.
- **`~/.claude`:** the sign-in, the settings, `CLAUDE.md`, hooks and plugins of Claude Code. What you change there holds for both, and both use up the same plan.
- **What GitHub allows in an hour.** Without a sign-in it answers 60 questions an hour for each internet address, whoever asks from there. V3 looks for a new release that way. If the hour is used up, that has to wait for the next one, and nothing else does. For pull requests each uses your `gh`, and so the limit of your account there.
- **The server of Flux's own relays.** The two are programs of their own, but on one server. If that is down, you reach neither V2 nor V3 from elsewhere until it is back. The agents go on meanwhile.
- **Processor and memory.** Nothing limits the sum of both: two agents at work in each are four at work.

## How much that is

Measured once by hand, on a Mac with 64 GB of memory that did other things too, with 6 sessions in each, all in the middle of a turn. The agents were small stand-ins. A real one takes more, so only the difference between the rows says something. The relays and the browser are not counted.

|          | processes | memory  | after both were killed and started again                                            |
| -------- | --------- | ------- | ----------------------------------------------------------------------------------- |
| V2 alone | 7         | 653 MB  | no session goes on until you write to it                                            |
| V3 alone | 7         | 691 MB  | the first session goes on after 1 second, the sixth after 26, 5 seconds between two |
| both     | 14        | 1356 MB | the same for each                                                                   |

So the two do not begin all their work at one moment after a crash. After an update of its own V2 does take up sessions by itself. That was not measured.

## Known limits

- **Another tool may run `git worktree prune` in the same repo.** git then forgets each worktree whose folder it cannot see at that moment. Keep V3's data folder on a disk that is always connected.
