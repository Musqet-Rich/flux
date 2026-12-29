# Try V3 on your Mac, beside V2

Eleven steps, from nothing to a chat with a real agent and back to nothing. V2 may go on running: V3 has its own folder (`~/.fluxd`, not `~/.flux`) and its own port (8797, not 8787).

## Read this first

- **It is for this Mac only.** Nothing here can be reached from another machine. A phone needs an address with HTTPS, and that is not part of this.
- **Use a normal terminal window,** not one inside V2. V2 ends what its sessions have started when a session is archived, so the start command refuses there.
- **It uses the Claude Code that is installed on this Mac, and its sign-in.** What you do here counts against the same plan as V2 and everything else you do with Claude. The app says who pays before each start.
- **Your own Claude settings apply,** also your hooks, plugins, MCP servers and `CLAUDE.md`, as in any `claude` you start yourself. A hook or plugin that keeps a file or a port of its own then shares it with V2's sessions.
- **Agents may do everything without asking.** There are no permission questions. An agent can change any file that you can, also outside its folder, and also the Claude settings that V2's sessions use. So begin in a folder made for this, with a harmless task.

All steps were followed as written, from an empty folder, but with a made-up agent in place of Claude Code. **The chat with the real one has not been tried by us.** You would be the first.

## Get it

You need Google Chrome, git, Node 24.11 or later with corepack, and Claude Code, signed in. Node 25 and later come without corepack: `npm install -g corepack`.

**1. See that all is there.**

```sh
node --version
corepack --version
claude --version
claude auth status
```

You see three version numbers, the first one `v24.11.0` or higher, and then the account Claude Code is signed in to. If Claude Code is missing or signed out, put that right now. fluxd looks for it only when it starts, so **after installing Claude Code, stop Flux and start it again**.

Then see that the three folders of this trial are not there yet, as step 11 deletes them with all that is in them:

```sh
ls -d ~/.fluxd ~/flux-v3 ~/flux-try
```

You see `No such file or directory` three times. If one of them is there, do not go on before you have moved it, or know that it may be deleted.

**2. Get the code.**

```sh
git clone --branch v3 https://github.com/Musqet-Rich/flux.git ~/flux-v3 && cd ~/flux-v3
```

You see `Cloning into` and the folder, and are in it.

**3. Build it.**

```sh
corepack pnpm install
corepack pnpm run build
```

The first command may ask whether corepack may download pnpm: say yes. It ends with `Done in` and a time. The second shows each part as it is built, the last one `apps/app build`, and ends with `Done in` and a time too.

## Start it

**4. Start.** Before you do, two things.

- **Always start it like this.** fluxd by itself goes to the public relay on the internet, unless `FLUXD_RELAY` names another. This command starts a relay on this Mac and sends fluxd there and nowhere else.
- **From now on it keeps things, in `~/.fluxd`:** your chats, the key of this Mac, and who was let in. All of it is plain text to whoever can read your files. What tools were given and what they gave back, so also the content of files and the output of commands, is kept in plain text for 90 days after a session is settled. That happens by hand, or by itself three days after you have seen that it finished. Claude Code keeps its own history of each chat in `~/.claude/projects`, as always.

```sh
corepack pnpm start
```

You see `Flux V3 is running at http://127.0.0.1:8797`, and what to type next. Leave this window open.

If it says that the port is taken, choose another one: `FLUX3_RELAY_PORT=8798 corepack pnpm start`. Use the same one each time. The app belongs to its address, so **after a change of port or relay every browser has to be let in again**.

**5. Let your browser in.** Open a second terminal window, go to the `flux-v3` folder, and type:

```sh
corepack pnpm fluxd pair
```

You see a link that begins with `http://127.0.0.1:8797/`. Open it in Chrome. The page shows six digits, and so does the terminal, which asks `Are they the same?`. If they are, type `yes` and press Enter.

The terminal says `It is a member now.`, and the page says `No sessions yet.` The link works once, for ten minutes. If that was too short, type the command again.

## Chat

**6. Make a folder for the agent.** In the second window:

```sh
mkdir ~/flux-try && echo ~/flux-try
```

You see the whole path of the folder, which the next step needs.

**7. Start a session.** Press **New** in the app. Write what you want done, for example `Write a short poem about the sea in poem.txt`. Copy the path from step 6 into **Folder, if it matters**. If you leave that empty, the agent starts in your home folder.

**Before you press Start, read the line below the folder. It says which sign-in is used and who pays.** You want to see `Uses the subscription` and your account. If it speaks of a cost per use, stop here unless you mean it.

Press **Start**. You are taken to the chat, and the answer appears there while it is written. When the turn is over, the session says `Finished`. In the list it stands under **Needs you** until you settle it, as it is for you to say whether anything is left to do.

If the session says that it needs you, the reason is above the message box, with what to do. Most likely Claude Code is signed out, or Flux found a key or another setting on this Mac that would change who pays. Then nothing is sent before you have answered yes or no.

**8. Go on, and stop a turn.** Write another message and press **Send**. For something to stop, ask for a long story. While it is being written, press **Stop**. The text ends, and below it you see `Stopped`. The next message goes on in the same chat.

## Close it, and come back

**9. Close and start again.** You can close the page at any time: the agent goes on, and the page shows what happened when you open `http://127.0.0.1:8797` again. Type it with `127.0.0.1`, as `localhost` counts as another address, where your browser was not let in.

To stop everything, press Ctrl-C in the first window. You see `Stopping.` and `Stopped.` A turn that is under way is cut off. After the next start it goes on, or asks you first if Flux cannot tell how far it came. If `Stopped.` does not come, press Ctrl-C again after a moment. **A program that an agent started and left running, such as a server, goes on.** The next start ends it.

To start again, in the `flux-v3` folder:

```sh
corepack pnpm start
```

You see the same as in step 4. Open `http://127.0.0.1:8797`: your chats are there, and nothing has to be let in again.

For a newer version, stop it, and type `git pull`, `corepack pnpm install` and `corepack pnpm run build` before you start it.

## Remove it

**10. Clear the browser, then stop.** Your browser has a key, which is of no use without the box. To delete it, open `http://127.0.0.1:8797` while Flux still runs, then Chrome's developer tools, **Application**, **Storage**, **Clear site data**. Do not use Chrome's list of sites for this: it deletes by name without the port, and so V2's app too, if you open that at `127.0.0.1`.

If an agent has left a program running, stop and start Flux once more, which ends it. After step 11 nothing does.

Then stop Flux with Ctrl-C, and wait for `Stopped.`

**11. Delete what it kept.** This cannot be undone, and takes all chats of V3 with it. V2 keeps nothing in these places. These are the three folders that were not there in step 1. Look once more that nothing of yours is in them.

```sh
cd ~
rm -rf ~/.fluxd ~/flux-v3 ~/flux-try
ls -d ~/.claude/projects/*-flux-try
```

The deleting may take a minute. The last command shows where Claude Code has its own history of the chats in that folder. Delete that folder too if you want it gone. What corepack and pnpm have downloaded stays in `~/.cache/node` and `~/Library/pnpm`, about 200 MB, as other projects may use it.

## What V3 cannot do yet

- Be reached from a phone or another machine, or send notifications.
- Work with a second box, or move a session to one.
- Make worktrees, or clone a repo: an agent works in the folder itself. Do not give it one where another agent is at work.
- Take pictures or files with a message.
- Change the model or the account on a screen. It uses Claude Code's own model and sign-in, and lets you pick an account only when a session waits for one. The settings, below the list, have only what works already.
- Let an agent open and lead other sessions (the Director and its team).
- Compact by button, or have an agent write notes first. Claude Code still shortens a long chat by itself.
- Ask before it goes on after a day or more of being off. It goes on by itself.
- Install or update itself.
