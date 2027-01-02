# Try V3 on your computer

Flux runs coding agents on your computer and shows them to you in the browser. You write what you want done, an agent does it in a folder of its own, and you look at the result, answer its questions and give it the next thing. You can close the page meanwhile: the agents go on.

This page is for a trial from the source. To install a released version, see [guide.md](guide.md).

It goes from nothing to a chat with a real agent, through all that the app has, and to the end of the trial, where you remove it.

## Read this first

- **It is for this computer only.** What you start here listens to this computer and to nothing else. A phone needs an address with HTTPS: see [A phone](#a-phone).
- **Agents may do everything without asking.** There are no permission questions. An agent can run any command that you can, and use what you are signed in to, such as git or `gh`. It can change any file that you can, also outside its folder, and also the settings of your own Claude Code. So begin with a harmless task.
- **It uses the Claude Code on this computer, and its sign-in.** What you do here counts against the same plan as everything else you do with Claude. The app says before each start who pays, as far as it knows.
- **Your own Claude settings apply,** also your hooks, plugins, MCP servers and `CLAUDE.md`, as in any `claude` that you start yourself.
- **What it keeps can be read by whoever can read your files.** It is in `~/.fluxd`, not encrypted: your chats, the files you sent and got, the worktrees, who was let in, and the key of this computer. Also what the agents did: each command, what it printed, and files they read. That part is deleted 90 days after a session is settled; you can change this in **Defaults**. Claude Code keeps its own history of each chat in `~/.claude/projects`, as always.
- **If Flux V2 runs here,** it may go on: V3 has its own folder (`~/.fluxd`, not `~/.flux`) and its own port (8797, not 8787). But use a normal terminal window, not one inside V2. V2 ends what its sessions have started when a session is archived, so the start command refuses there.

Each step was followed as written, on a Mac, in a new folder, but **with a made-up agent in place of Claude Code. The chat with the real one was not tried by us.** What else was not tried stands with it, or under [Known limits](#known-limits).

## Get it

You need Google Chrome, git 2.31 or later, Node 24.11 or later with corepack, and Claude Code, signed in. Flux was tested with Claude Code 2.1.348 to 2.1.358; if yours is much older, update it first. Node 25 and later come without corepack: `npm install -g corepack`.

**1. See that all is there.**

```sh
node --version
corepack --version
git --version
claude --version
claude auth status
```

You see four version numbers, the first one `v24.11.0` or higher, and then the account that Claude Code is signed in to. Flux looks for Claude Code only when it starts, so **after installing it, stop Flux and start it again**.

Then see that the three folders of this trial are not there yet, as the last step deletes them with all that is in them:

```sh
ls -d ~/.fluxd ~/flux-v3 ~/flux-try
```

You see `No such file or directory` three times. If one of them is there, do not go on before you have moved it, or know that it may be deleted.

**2. Get the code.**

```sh
git clone --branch v3 https://github.com/Musqet-Rich/flux.git ~/flux-v3 && cd ~/flux-v3
```

**3. Build it.**

```sh
corepack pnpm install
corepack pnpm run build
```

The first command may ask whether corepack may download pnpm: say yes. pnpm may also show a box that says an update is available. Leave it: this version belongs to the code. Both commands end with `Done in` and a time.

## Start it, and let your browser in

**4. Start.**

```sh
corepack pnpm start
```

You see `Flux V3 is running at http://127.0.0.1:8797`, and what to type next. Leave this window open.

**Always start it like this.** By itself `fluxd`, the part that runs the agents, goes to the public relay on the internet, unless `FLUXD_RELAY` names another. This command starts a relay on this computer and sends fluxd there and nowhere else.

If it says that the port is taken, choose another one, and the same one each time: `FLUX3_RELAY_PORT=8798 corepack pnpm start`. The app belongs to its address, so after a change of port every browser has to be let in again.

**5. Let your browser in.** Open a second terminal window, go to the `flux-v3` folder, and type:

```sh
corepack pnpm fluxd pair
```

You see a link that begins with `http://127.0.0.1:8797/`. Open it in Chrome. The page shows six digits, and so does the terminal, which asks `Are they the same?`. If they are, type `yes` and press Enter. The terminal says `It is a member now.`, and the page says `No sessions yet.`

The link works once, for ten minutes. If that was too short, type the command again. Wherever the page says `fluxd pair`, it means this command: `corepack pnpm fluxd pair`, in the `flux-v3` folder.

If you let in another browser later, it may ask you about the ones that were there before, or about one that you removed. Each is called by its own name, with the one you gave it in Flux beside it, such as `Kitchen (in Flux: Harbour)`. One without a name of its own is called `No name`, with the first signs of its id. Keep what you know. Asked whether you removed one, say yes only if you did. If you did not, remove the one that says so.

## The first session

**6. Make a folder for the agent.** In the second window:

```sh
mkdir ~/flux-try && echo ~/flux-try
```

You see the whole path of the folder, which the next step needs.

**7. Start a session.** Press **+** above the list. Many buttons show only an icon: rest the mouse on one, or go to it with Tab, and its name comes up. Write what you want done, for example `Write a short poem about the sea in poem.txt`. Below it is a row of small menus. Press **No repo**, choose **Another folder…**, and copy the path from step 6 into **Folder**. If you leave it at **No repo**, it starts in the folder above your repos. That is your home folder, unless you name another when you start Flux: see [below](#what-else-there-is).

**Before you press Start, read who pays.** If it is your normal sign-in, it stands in the last menu, **...**. You want to see `Uses the subscription` and your account. Anything else is said on the screen itself, below the menus. If it speaks of a cost per use, stop here unless you mean it. At the very first start it may say for a moment that the box has not said yet which sign-in it uses.

Press **Start**, the arrow. You are taken to the chat, and the answer appears while it is written. When the turn is over, the session says `Finished`. In the list it stands under **Needs you** until you settle it, as it is for you to say whether anything is left to do.

If the session needs you instead, the reason is above the message box, with what to do. Most likely Claude Code is signed out, or Flux found a key or a setting that would change who pays. Nothing is sent before you have answered.

## What else there is

Try these in any order.

**A repo and a worktree.** For work on code, press **No repo** and choose one that is on this computer already, or **A repo by its address…**. Do not choose `flux`: that is this trial itself, and step 13 deletes it. Flux clones it if it has to, and makes a worktree for the session: a folder and a branch of its own, with the code as the remote has it now. So several agents can work in one repo and not get in each other's way. Your own checkout is not touched. If `gh` is installed and signed in, the details also show the pull requests that the agent opened, with their checks. Files that git ignores, such as `.env`, and submodules do not come along into a worktree. If the repo has no remote, or only a folder on this computer as its remote, the worktree starts from the branch as it is here.

Flux finds the repos in your home folder, up to four levels down, and puts clones there. On a Mac it does not look in Documents, Desktop, Downloads and the like. If your repos are there, or anywhere else, name that folder each time you start. Clones go there too:

```sh
FLUXD_REPOS=/the/whole/path corepack pnpm start
```

**Pi.** If the coding agent Pi is installed when Flux starts, you can choose it for a new session: in the menu **...**, under **Coding tool**. Claude Code stays the usual one. Pi works with the model that you set up in it yourself. Flux changes nothing there. **It does not know who pays for that model, and does not ask before it costs something,** so look in Pi first. Pi asks no permission questions either. It gets pictures only as files.

**Pictures and files for the agent.** Press the clip beside the message, paste, or drop them on the chat. A picture is made smaller, and what the camera wrote into it, such as the place, is taken out. If the app cannot do that with a picture, it says so before you send. Videos, GIFs and other files go as they are, with all that is written in them.

**Files from the agent.** Ask for one: `Make a table of the planets as a CSV file and send it to me`. It appears in the chat, and a press on it downloads it, of any size. All such files are in one folder of this computer, `~/.fluxd/files`. Every session here can use it, and you see it in the **Files** tab under **Shared files**. The chat only points there: if a file was changed or deleted in the folder, you are told when you press it. Flux deletes nothing in it by itself. We downloaded a file of 110 MB whole in this way on one computer, also with the line broken halfway. While it comes, the browser keeps a copy of its own, which goes about three minutes after such a download.

**While it works.** What you send reaches the agent as soon as it can read it, in the middle of its work. **Queue instead** lets the message wait for its turn. What waits can be changed, sent at once or removed. **Stop**, the filled square, ends the turn: below the text you see `Stopped`, and the next message goes on in the same chat. A message that the agent had not read by then is held until you write again or send it.

**Answer an earlier message.** Press **Reply** below it, the bent arrow, and write. The agent gets your words together with what you answer, and your message shows which one that was: a press on it leads back there. A command such as `/compact` goes alone.

**What the agent did.** Once a turn has used tools, a line in the chat says how many, such as `This turn used 3 tools`. Press it, and then a tool: you see what it was given and what it gave back. While the turn runs, the tools that are done open in the same way.

**Questions.** A session whose agent ends with a question comes to the top of the list, with the question in its row. Answer in the chat.

**Details.** The button at the top right of a chat opens them. On a narrow screen they lie over the chat.

- **Overview:** what the session runs on and has cost, the size of its context, what it left running. The cost is what the work would have cost by use: with a subscription, nobody bills you for it. **Session** has the model, the effort and **Remove worktree…**. **Context** has **Compact now**, with which the agent sums up what it knows and goes on with that, and **Clear the context**, after which it knows nothing of the chat any more.
- **Changes:** each file that was changed, with its lines. This needs a repo.
- **Files:** the files in the folder of the session, to look at. Names that git ignores are left out.
- **Terminal:** one command at a time, in the folder of the session. It is no full terminal: a program that draws a whole screen, such as an editor, does not work there, nor one that asks for an answer. Nothing that a command starts there goes on after it.

They open on the part that you looked at last.

**The list.** **⋯** in a row puts a session elsewhere, renames it, settles it, snoozes it, or deletes it. A drag puts it elsewhere too. A deleted one can be brought back for 7 days, from **Recently deleted** at the end of the list. After that it is erased. The session that you have open keeps its place in the list, also when it begins to work, until you open another or put it somewhere yourself. Only if it needs you does it go to **Needs you**, and back once you have answered. The number beside a heading is the number of rows below it.

**Search,** above the list, finds sessions, words in chats, and the pages of the settings by their names. A message that you pick opens where it stands in the chat.

**Settings:** the sign with three lines at the foot of the list.

- **Boxes:** this computer, its name, and **Open terminal** for commands outside any session.
- **Defaults:** what a normal send does, model and effort, when to compact, and when quiet sessions settle. **After a long time away** is what happens with work that was cut off, and **Keep tool details** how long Flux keeps what the agents did. **Remove merged worktrees** is on: if you settle a session and all its pull requests are merged, its folder goes, with ignored files such as `.env` in it. A folder with work that is not at the remote stays.
- **Agent setup:** what every agent is told.
- **Notifications:** this browser can tell you when an agent needs you, also with the page closed, as long as Chrome runs. That works at `127.0.0.1` without HTTPS too. If Chrome does not let the page do so, allow it in Chrome's settings for this page. The notice goes through the push service of the browser's maker, encrypted. **Not tried against a real push service.**
- **Appearance,** and **Devices:** every browser that was let in, and the way to remove one.
- **Help:** the keys, and a report to copy if something does not work.

## A phone

**Not possible with this trial.** A phone lets a page keep a key only at an address with HTTPS, and this relay is on your computer without one. An installed Flux goes to a relay that has it: [guide.md](guide.md#let-in-your-browser).

**iPhone is untested.** If a browser cannot keep the key that Flux needs, Flux says so and does not pair. Safari on a Mac is known for that.

## Close it, and come back

**8. Close the page** at any time. The agents go on, and the page shows what happened when you open `http://127.0.0.1:8797` again. Type it with `127.0.0.1`, as `localhost` counts as another address, where your browser was not let in.

**9. Stop everything:** press Ctrl-C in the first window. You see `Stopping.` and `Stopped.` A turn that is under way is cut off. After the next start it goes on by itself, or asks you first, if Flux was off for more than a day or cannot tell how far it came. If `Stopped.` does not come, press Ctrl-C again after a moment. **Programs that an agent left running, such as a server, are ended too, but on a Mac not all.** In our trial two small servers in Node were ended. Two programs that belong to macOS itself, a shell script and `nc`, went on, also after the next start. So before you stop Flux, stop what you do not want to go on: see step 12.

**10. Start again:** `corepack pnpm start` in the `flux-v3` folder. Your chats are there, and nothing has to be let in again.

For a newer version, stop it, and type `git pull`, `corepack pnpm install` and `corepack pnpm run build` before you start it.

## Remove it

**11. Keep what you need.** Do this while Flux runs.

- For each session with a repo: **Details**, **Overview**, **Session**, **Remove worktree…**. If there is work in it that is nowhere else, Flux says so and leaves it. Commit and push that work, or copy it, and try again. The branch stays in your repo. Files that git ignores go with the folder, and are named first.
- Then look at what is left:

```sh
ls ~/.fluxd/worktrees ~/.fluxd/files ~/flux-try
```

What you see here is deleted in step 13: the worktrees that had to stay, the files that agents gave you, and what is in your trial folder. Copy what you want to keep. `No such file or directory` for one of them is fine.

Repos that Flux cloned are beside your others and stay until you delete them. So do the branches it made, most of them called `flux-` and a few letters.

**12. Stop the work, clear the browser, then stop Flux.** Press **Stop** in every session that still works, and remove what still waits there. If an agent has left a program running, stop it before you close Flux: **Details**, **Overview** lists what a session left running, with a button for each. What an agent started with `nohup` is not in that list: ask it to stop that itself.

Turn notifications off, if they were on. Then, while Flux still runs, open Chrome's developer tools on the page, **Application**, **Storage**, **Clear site data**. Do not use Chrome's list of sites for this: it deletes by name without the port, and so V2's app too, if you open that at `127.0.0.1`.

The page may show the old list until you load it again.

Then stop Flux with Ctrl-C, and wait for `Stopped.`

**13. Delete what it kept.** This cannot be undone, and takes all chats of V3 with it. V2 keeps nothing in these places. These are the three folders that were not there in step 1. If one of them was there before Flux, take it out of the line.

```sh
cd ~
rm -rf ~/.fluxd ~/flux-v3 ~/flux-try
ls ~/.claude/projects | grep -e '-flux-try$' -e '--fluxd-worktrees-'
```

The last command shows where Claude Code keeps its own history of these chats. Each name is the path of a folder with `-` for every other sign, so the one of step 6 is your home folder and then `-flux-try`. Delete only names that you know from this trial, one at a time, with the name in place of `NAME` and no space before it:

```sh
rm -rf ~/.claude/projects/NAME
```

A session without a folder ran in your home folder, or in the one you named with `FLUXD_REPOS`. Its history is among those of your own chats there, so leave that folder.

If Flux had to leave a worktree and you have deleted it here, type `git worktree list` in its repo. For each line with `.fluxd/worktrees` in it: `git worktree unlock` and the path as it stands there, then `git worktree remove` and the same path. Do not use `git worktree prune`: it also forgets worktrees on a disk that is not connected.

**What stays.** Claude Code may also name these folders in `~/.claude.json`, and what it puts in the temporary folder of the system goes by itself in time. Chrome remembers that this page may show notifications: take that back in its settings for this page. What corepack and pnpm have downloaded stays in `~/.cache/node`, `~/Library/pnpm` and `~/Library/Caches/pnpm`, on Linux in `~/.cache/node`, `~/.local/share/pnpm` and `~/.cache/pnpm`, about 250 MB, as other projects may use it.

## Known limits

**Not tried**

- A real iPhone or iPad.
- Notifications against a real push service.
- A computer that sleeps while an agent works.
- Pi with anything but a small model on our own computer, and one of its compactions that succeeds. We used Pi 1.12.0.

**Work and money**

- A cost says "At least" for good once a turn was cut off by a crash, or a message was given back unread.
- A clone that stands still is given up after two minutes, and after an hour in any case. Then it is tried once more over ssh.
- Several sessions begun at the same moment in one new repo: one may fail. **Try again** helps.
- While a worktree is made there is no **Stop**.
- On a Mac, some programs that an agent left running go on after Flux is stopped, and the next start does not find them. After a crash of Flux, or a second Ctrl-C, this was not tried.
- A pull request opened without `gh` is not known to its session.
- Files that git ignores go with a worktree, and are named only afterwards if they came while you looked.
- If `fluxd remove --with-data` is cut off while it deletes a worktree with submodules, what is left of that worktree can stay: git cannot say any more what is in it. It is named, and nothing is lost by it. Delete it yourself.
- A picture that is damaged in the middle can be refused each time. Clear the context, or begin a new session.
- A large picture that moves reaches the agent only as a file.

**Seeing and showing**

- A file over 20 MB is not shown in the Files tab, not even its beginning. If an agent gave it to you, it can be downloaded.
- A download ends when you close or reload the page, and then begins anew. A break of the line does not end it.
- What you have written in a message box and not sent stays when you reload the page, and so do the instructions for all agents. All else that you wrote is lost: files that you added, a repo that you chose for a new session, a change of a message that waits, a message that could not be sent, and what you typed in another field, such as a command at the terminal.
- A private window downloads at most 250 MB at a time.
- An agent can send you a file that git ignores, but not one whose name says that it holds secrets.
- After a reload, a change that waits for a sleeping computer is not shown. It is not lost.
- Videos and sound are not played in the page. Save them.

**Notifications**

- If the browser changes its push address while the app is closed, nothing comes until you open it.

**To come later**

- A session that moves to another computer.
- Updates without anybody asking for them. A build from the source, as here, is not updated by Flux at all: see [Close it, and come back](#close-it-and-come-back).
