# Use Flux

Flux runs coding agents on your computer and shows them to you in the browser. You write what you want done, an agent does it, and you look at the result and answer its questions. The part on your computer is called **fluxd**, and a computer with it is a **box**.

This page is for a released version. To build Flux from its source and try it first, see [try-it.md](try-it.md), which also goes through all that the app has.

## Before you begin

- **Agents may do everything without asking.** An agent can run any command that you can, change any file that you can, and use what you are signed in to.
- **What an agent's tools read and print is kept as it is,** passwords and keys too, on the box that ran them: for 90 days after the session is settled, or as long as "Keep tool details" in the settings says. Of a session that is never settled it stays. Every browser that you let in can open it in the chat.
- **Flux uses the coding agent that you have installed, with its sign-in.** It never signs you in. What agents do counts against your own account there. For Claude Code the app says before each start who pays, as far as it knows: on the screen, or in the menu "..." if it is the normal sign-in. For Pi it does not know.
- **V2 can stay.** Both can run side by side for one person: [beside-v2.md](beside-v2.md).

## What you need

- macOS, or Linux. As a service it needs systemd there: see [On Linux](#on-linux). Without that you start fluxd yourself.
- Node 24.11 or later, and git 2.31 or later.
- Claude Code or Pi, installed and signed in by yourself.
- Google Chrome.

## Install

**1. Get the line.** It is in the notes of the version that you want, on the [page of the releases](https://github.com/Musqet-Rich/flux/releases). Versions that begin with `3.` are V3. The line has its version in it and installs that one and no other.

**2. Type it in a terminal window of your own,** not in a session of an agent, and without `sudo`. The script loads fluxd, checks that it is what was signed, and only then puts it in place. fluxd then runs as a service. On a Mac it starts when you log in, and on Linux with the computer. You see, with the version in it:

```
fluxd … is installed and runs as a service.
```

It also says what to type for `fluxd` in this terminal. If `~/.local/bin` is not on your PATH, that is the whole path, and it shows the line to add to the file that your shell reads at its start. It changes no such file itself. On Linux without systemd you see `is installed.` and start it yourself by typing `fluxd`.

If it stops, it says why and what to do. Unless it says something else, nothing was changed, and you can type the same line again. It installs nothing into a folder that is a link or that others can write in, and says which one it is. If fluxd is installed already, it says so and changes nothing: to go to a newer version, see [Update](#update).

**To read the script first,** type the line without `| sh` at its end, and with `-fsSLO` in place of `-fsSL`. That only saves `install.sh` in the folder you are in. Then:

```sh
shasum -a 256 install.sh
sh install.sh
```

Go on to the second line only if the first shows the SHA-256 that the notes of the release have. On Linux the first may be `sha256sum install.sh`. The script cannot prove by itself that it is the right one: whoever could change it could also change what it checks.

### If there is a box already

If `~/.fluxd` has a box in it, nothing is installed. You see what is in it, which worktrees have work that may be nowhere else, and a line for each way on. It is the same line with a word behind it:

- `| sh -s -- --keep-box` goes on with that box. Your chats and devices stay. It is offered only if this version can read the box.
- `| sh -s -- --set-aside` moves it into a folder beside it and begins as a new one. Nothing is deleted, and the worktrees stay where they are. Then you let in your devices again.

If you saved the script and typed `sh install.sh`, type `sh install.sh --keep-box` or `sh install.sh --set-aside` instead. Then it is still the file that you checked.

Neither is done while another fluxd runs on that box. Stop that one first, with Ctrl-C in its window. If it is the service of a fluxd whose program is gone, the script says what to type.

**To go back to a box that was set aside,** type these, one after the other:

```sh
fluxd service remove
fluxd data back
fluxd service install
```

Without a service, press Ctrl-C where fluxd runs, type `fluxd data back`, and start `fluxd` again. The box that you had until then is set aside in its turn. Devices are as they were in the box that comes back, so one that you removed since is a member again: remove it once more.

**If you use `FLUXD_DATA` or `FLUXD_REPOS`,** set them in this terminal before any of these lines, and before the line that installs: `export FLUXD_DATA=…` and `export FLUXD_REPOS=…`, each with the whole path. The service takes them from there. What the file of a service says counts where the terminal sets nothing, so the script may look at another folder than `~/.fluxd`. `fluxd service remove` deletes that file, and on a Mac so does `fluxd remove`. A value that is only put in front of `curl … | sh` reaches `curl` and not the script.

### On Linux

fluxd is a service of your own systemd, with the same commands as on a Mac. It runs on when you log out, and starts with the computer. For that the installation turns on what systemd calls lingering, which holds for all services that are yours. If only the administrator may do that, it shows the line to type, and until then fluxd ends when you log out.

- **Before `fluxd remove` type `fluxd service remove`.** As long as the service is there, `fluxd remove` changes nothing and says so.
- **After `fluxd update --back` type `fluxd service install`.** Until then the service runs the version that you wanted to leave. Back at `3.0.0-rc.3` or earlier, no command of fluxd knows the service. End it with `systemctl --user disable --now me.fluxagent.fluxd.service`, and start `fluxd` yourself.
- **`git push` with a key that has a passphrase does not work** where the service runs without your login, as it has no ssh agent of your desktop. Use a key without one for it, or `gh auth login` with HTTPS.
- **If it says that systemd does not answer,** you are mostly in a shell of `su` or `sudo`. On NixOS it can also be that there is no `/bin/systemctl`. Then fluxd cannot be a service, and you start it yourself.

## Let in your browser

**1.** Type `fluxd pair`. You see a link, which works once, for ten minutes. If your box is not at its relay yet, as in the seconds after you chose another relay, it waits for that first, for 40 seconds at most.

**2.** Open the link in Chrome. The page shows six digits, and so does the terminal, which asks `Are they the same?`

**3.** Compare them. If they are the same, type `yes`. The terminal says `It is a member now.` If they are not, type `no`: somebody else may have the link.

For one more device, open **Settings**, **Devices**, **Add a device** in a browser that is in already. Open the link that it shows on the other device, compare the six digits, and press **They are the same, let it in**.

**If you see "Flux can't pair with this browser" or "Flux can't pair with this device",** that browser loses the key that Flux needs, and Flux lets it in nowhere. Nothing on your side is broken. Install a software update if there is one, or use another browser or device. Safari on a Mac is known for it. **iPhone is untested.**

## Choose the folder with your repos

Flux looks for your repos in your home folder, up to four levels down, and puts a repo that it clones there too. On a Mac it does not look in Documents, Desktop, Downloads and the like. If your repos are there, choose that folder; your Mac then asks about it, and the answer must be **Allow**.

To have Flux use another folder, type this with the whole path of yours. Flux then looks in that folder only, so choose one that has all your repos in it:

```sh
export FLUXD_REPOS="/the/whole/path"
fluxd service install
```

Both lines in the same terminal window, and not in a session of an agent. **The service starts again, so turns that run now are cut off.**

The folder stays until you set another one or remove the service, also if you type `fluxd service install` again without the first line. To go back to your home folder, set it: `export FLUXD_REPOS="$HOME"`. Leaving it out changes nothing.

Without a service, type the first line and then start `fluxd` in the same window, each time.

**If your Mac asks whether a program such as `node` may use files on a network volume or another disk,** Flux, or something that an agent runs, wants to read there. If your repos are not on that drive, **Don't Allow** is fine, and everything else works. Flux does not look for repos on other drives that are in your home folder. They are found only if you choose their folder as above, and then the answer must be **Allow**. The same holds if the folder with your repos, such as `~/code`, is a volume of its own: choose it as above, or Flux takes the repos in it for missing and may clone them again.

**If a repo is missing that keeps its own files elsewhere,** as after `git clone --separate-git-dir`: in the home folder of a Mac, Flux does not follow its `.git` file out of that folder, to another drive, or into a folder that your Mac asks you about, such as Documents. So it takes the repo for missing and may clone it again. Choose the folder that the repo is in as above, and Flux finds it.

## Update

Flux updates only when you ask for it.

- **In the app:** **Settings**, **Boxes**, and open the box. Press **Look for a newer version**, and then **Update to** with the version behind it.
- **At the terminal of the box:** `fluxd update`.

If the notes of a version say that all devices have to be let in again, it sets your box aside and begins as a new one. Nothing is deleted, but your chats are not shown there any more.

The box loads the new version and checks it while everything goes on. Then it begins no new turn and waits up to ten minutes for those that run. Agents that use a tool meanwhile are warned, so that they can write down what they know. The chat shows that as `Flux: an update is coming`. **What still runs then is cut off.** The agent goes on after the update and is told that there was one. What its subagents had not written down may be lost. **Update now, without waiting** or `fluxd update --now` cuts at once, and without a warning if none was given yet.

fluxd is away for some seconds and comes back by itself. If it does not run as a service, it waits for no turn: the new version is in force from the next start, and you stop fluxd and start it again yourself.

The app itself comes from the relay. When there is a newer one, it says `A newer version of this app is there` with the buttons **Reload** and **Later**.

### Go back

If a new version does not work, type this at the terminal of the box, in a window of your own:

```sh
fluxd update --back
```

You see `is in force again`, with the version from before, and on a Mac the service goes on with it. On Linux it does so once you type `fluxd service install`. **It does not wait: turns that run are cut off at once,** and the agents go on after it, as after an update. Without a service, stop fluxd and start it again yourself. This works even if the new version does not start at all. There is one step back, not two. The box does not go to the newer version again until you ask for it. If the files of the version before are damaged, it says so and changes nothing.

**Back to `3.0.0-rc.2` or earlier:** those versions do not know that Flux now locks its worktrees. Your sessions go on in them, and nothing in them is lost. But that version does not remove them, and says `Somebody locked it with "git worktree lock"`. To remove one there, type `git worktree unlock` and its path in its repo, and then press **Remove worktree…**. Once you update again, Flux removes them as before.

Your data stays as it is, with one exception. If the newer version could not read the data from before, it had set it aside and begun as a new box. Then the way back also puts the old box back, and sets the newer one aside. That box has its members as they were then, so one that you removed since may be in again. You see the list: look through it.

## If something is wrong

**Look at the service:**

```sh
fluxd service status
```

It says whether the service runs, which version is in force and which one you can go back to, where the data is, and whether it finds Node, `claude`, `git` and `gh`. If one of these is `NOT FOUND` although you have it, type `fluxd service install` in a terminal that finds it. That starts the service again, so turns that run are cut off.

**If the page does not open or reaches no box,** or `fluxd pair` says that your box is not at its relay, type `fluxd relay` at the box to see which one it uses. The relay passes everything between the app and your box. While it is away the app does not open, but the agents go on, and all is there when it is back.

### A box that cannot update itself

**If this began with an update, [go back](#go-back) first.** That works also if fluxd does not start any more.

Otherwise see whether that computer reaches `github.com`, and type `fluxd update`. If its program is damaged, `fluxd` and mostly what you type behind it show only an error of Node, such as `SyntaxError` with lines of code. Install Flux anew there if it still fails after a day, if fluxd does not start any more, if you see such an error, if it says `Install fluxd again`, or if it says that something newer is not signed as a release is. Take the line from the notes of the newest version, and type it with `| sh -s -- --keep-box` at its end in place of `| sh`.

It checks the release and puts it in the place of what is there, also what is missing or damaged. **Your chats, devices and worktrees stay.** The service is started again, so turns that run then end. The version from before stays for `fluxd update --back`, if its files are whole.

It changes nothing and says why if

- the release is older than what the box had, or cannot read its data. Then take the line of the version that you had, which it names if it can, and type `fluxd update` after it;
- an update is under way, or a fluxd that is not the service runs on the box;
- there is a file in the way that is not from an installer.

If nothing says any more which version the box had, it says so and goes on. The release may then be older than that one.

## A lost phone or browser

**Lost or stolen:** remove it at once. In another browser that is in: **Settings**, **Devices**, **Remove** beside it. Answer **Was it lost or stolen?** with **Yes**, and say since when. Devices that came in since then through it are shown too, ticked, and go with it. If you have no other browser, use the terminal of the box:

```sh
fluxd members
fluxd members remove <id>
```

The first shows all members with their ids. The second removes one for good, and asks the same as the app: `Since when is it lost, or in the wrong hands?` Answer with the day, or the day and the time, such as `2026-12-24 18:30`. If you only press Enter, nothing that came in through it is ticked. Then it lists the other members. What came in since that time is ticked and goes too, and you can change the ticks before you say `yes`. What the device had seen before, it has seen.

**The browser lost its key,** for example because you cleared its data: let it in again with `fluxd pair`. It is a new device then, so remove the old one.

## Where things are

| What                              | Where                                               |
| --------------------------------- | --------------------------------------------------- |
| The program                       | `~/.local/share/fluxd`                              |
| The command `fluxd`, a link to it | `~/.local/bin/fluxd`                                |
| The service, on a Mac             | `~/Library/LaunchAgents/me.fluxagent.fluxd.plist`   |
| The service, on Linux             | `~/.config/systemd/user/me.fluxagent.fluxd.service` |
| Your data                         | `~/.fluxd`, or the folder that `FLUXD_DATA` names   |
| What fluxd says as a service      | `fluxd-output.txt` in the folder of your data       |

**The data is not encrypted.** Whoever can read your files can read your chats, the files you sent and got, and the key of the box. The coding agents keep their own history of each chat where they always do.

## Remove Flux

**1. Stop the work.** Press **Stop**, the filled square, in every session that still works. On a Mac some programs that an agent left running go on after Flux has ended, and then nothing shows them any more. So stop them now: **Details**, **Overview** lists what a session left running, with a button for each. What an agent started with `nohup` is not in that list: ask it to stop that itself.

**2. Save the work,** while Flux still runs. For each session with a repo: **Details**, **Overview**, **Session**, **Remove worktree…**. If there is work in it that is nowhere else, Flux says so and leaves the folder. Commit and push that work, or copy it to another place, and try again. Files that git ignores, such as `.env`, go with the folder.

Then look at what is left:

```sh
ls ~/.fluxd/worktrees ~/.fluxd/files
```

These are the worktrees that had to stay, also those of a box that you set aside, and the files that agents gave you. No session shows the worktrees of a box that was set aside. Go into each folder that is left in `~/.fluxd/worktrees` and type `git status`: it shows what has no commit, but not the files that git ignores. Commit and push what you want to keep, or copy it. **Nothing in step 4 deletes work that may be nowhere else, or the files from agents.** But whoever deletes the folder by hand later loses them. `No such file or directory` is fine.

**3. Clear the browser:** on the page of the app, open Chrome's developer tools, **Application**, **Storage**, **Clear site data**.

**4. Take fluxd away.** Where it runs in a terminal window, press Ctrl-C there first. Where it is a service on Linux, type `fluxd service remove` first, which ends the turns that run. Then type one of two lines.

**To keep your chats** for a later installation:

```sh
fluxd remove
```

If sessions are at work, it names them and asks first. If none is, it does not ask. It ends the service and takes away the program, the command and the folders that the installation made, if nothing else is in them. What agents left running is ended too, as far as it is found. One that still runs is named, with what to type to end it.

You see `fluxd is removed.` **Your data is still there,** and it says where, also the boxes that were set aside, and gives the line with which a later installation goes on with it. What is not from the installer or was changed stays too, and is named. Move it away before you install again.

**If you want nothing of it any more:**

```sh
fluxd remove --with-data
```

It does the same, but asks in any case, and **deletes the data of this box for good:** its key and its pairing with your devices and other boxes, all sessions with their whole history, attachments and notes, and the boxes that were set aside, with all of that. Before anything is changed it shows the whole list, each folder by its path, and asks once. Only the whole word `yes` goes on. Anything else changes nothing, and so does a line that is not typed at a terminal. What you typed or pasted before the question is there does not count.

After the `yes` it ends fluxd and what its agents left running, and looks once more before it deletes anything. If something may still run, or if what git ignores in a worktree is not as it was in the list, **it stops with fluxd ended and all of the data still there.** It says what runs and how to end it, or which worktree it is, and gives the line to type: that shows the list anew and asks again. If it stops for the same worktree each time, a program of yours writes there, such as a server that you started: end that first.

- **Worktrees** go if all work in them is saved: committed, and at a remote or, in a repo without one, in the branch that the repo itself is on. What git ignores in them goes too, such as `.env`, and the list names it. git forgets them, and their branches stay. **One with work that may be nowhere else stays** and is named, with the lines to type once you have saved it. One in which another disk is mounted stays too, whatever else is in it, and is named apart from the others: **take that disk out (unmount it) before you type its lines or delete anything there.** Else git, or whoever deletes the folder, deletes what is on the disk. So does one with something in it that cannot be read, as nobody can say whether a disk is in there. One whose removal had begun before is looked at in the same way. One that fluxd had only begun to make goes too, as no agent has worked in it. After those lines the folder `~/.fluxd/worktrees` is still there: delete it yourself once nothing in it is needed and no other disk is mounted in it any more.
- **Your shared files stay,** in `~/.fluxd/files`. So does whatever else you have put into the data folder, whatever is behind a link, and a folder beside it that is only named like a box that was set aside. If another disk is mounted somewhere in the data, fluxd touches nothing on it and names it. Take it out before you delete the folder that it is in. If the data folder is itself where a disk is mounted, it is emptied and the folder stays.
- **Your repos stay,** and so does what Claude Code itself keeps of its chats. What Pi keeps of them is in the data, and goes.
- **Your other boxes still list this one.** It gives the line that takes it off there.

You see `fluxd and its data are removed.` and what is still there. If you see neither of the two, see [below](#if-fluxd-remove-stops).

A version before `3.0.0-rc.3` does not know `--with-data`: type `fluxd update` first. If you have typed `fluxd remove` and want the data gone after all, type the line that it gave you, which installs fluxd again, and then `fluxd remove --with-data`.

### If `fluxd remove` stops

It says why, and mostly what to type. Nothing was changed if

- you typed it in a session of an agent, or with `sudo`. Type it in a terminal window of your own;
- a program uses the folder of fluxd, such as a fluxd in a terminal window, or an editor with one of its files open. End that first;
- somebody changed the file of the service. Keep a copy if you need it, and type the two lines that it shows. The first ends the turns that run, without a question;
- the data folder is in the folder of the versions, `~/.local/share/fluxd/versions`, or `FLUXD_DATA` in your terminal is not the folder of the service;
- an update is under way, or it cannot read a folder that it has to look at.

With `--with-data` it also stops if

- the data folder is not there, or no box is in it. So it never deletes a folder that only has the name;
- your home folder or the program is in the data folder;
- a fluxd runs on a box that was set aside;
- there are worktrees and git does not work, as then nobody can say whether work in them is saved.

If something cannot be deleted, it stops there and names it, with what the system says against it. By then some of the data may be gone. Mend that, and type the line that it gives.

**If you deleted worktrees by hand,** a repo may still list them: `git worktree list` in that repo shows it. Flux locks its worktrees, so that no other tool has git forget them. So type `git worktree unlock` with its path first, and then `git worktree remove` with the same path. That takes it out, and its branch stays. The same helps if you moved the data folder to another disk, and a worktree that you deleted there still holds its branch.

If the data folder is not there just then, such as on a disk that is not connected, it says which one it was. If a box was being set aside or put back when that was cut off, it names the folders that the box is in. No box is lost by it.

If it was cut off, type the same again: it goes on with what is left. Only a worktree with submodules that was cut off in the middle can stay, see the [known limits](try-it.md#known-limits). If there is no box any more by then, it says so, and you type `fluxd remove`. If the command is gone by then but `~/.local/share/fluxd` is still there, type the line that installs once more, with `--keep-box` behind it if you have a box, and then the same as before. A program that you had moved aside to `~/.local/share/fluxd.damaged` stays: delete it yourself.

## Known limits

- **After a restart of the Mac, Flux starts only once you have logged in.** Until then no agent works and the box cannot be reached.
- **If the relay is away, the app does not open.** The sessions go on.
- **An update cuts off turns that still run after ten minutes.** An agent that uses no tool meanwhile, or one that takes longer, learns of it only afterwards. Going back with `fluxd update --back`, installing with `--keep-box` and `fluxd remove` warn no agent.
- **A browser that loses its key has to be let in again,** as a new device.
- **iPhone is untested.**
- A Mac that sleeps does not work. Flux does not keep it awake.
- fluxd is a service on macOS only.

[try-it.md](try-it.md#known-limits) has the smaller ones.
