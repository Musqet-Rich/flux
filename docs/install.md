# Install fluxd

fluxd is the part of Flux that runs on each of your computers. One line installs it, on macOS or Linux, for your user only and without `sudo`. **There is no release yet,** so the address below leads nowhere until there is one.

You need Node 24.11 or later, git 2.31 or later, and Claude Code or Pi, signed in. Type it in a terminal window of your own, not in a session of an agent.

```sh
curl -fsSL --proto '=https' https://github.com/Musqet-Rich/flux/releases/download/v3.0.0-rc.1/install.sh | sh
```

The version is in the address, and that is the one you get. The script loads it, checks that it is what was signed, and only then puts it in place. On a Mac it then runs as a service, which starts when you log in. On Linux you start it yourself, with `fluxd`. To let in your browser, type `fluxd pair`.

If it stops, it says why and what to do. Unless it says something else, nothing was changed, and you can type the same line again.

## Look at the script first

The script cannot prove that it is the right one: whoever could change it could also change what it checks. If you do not want to run it unseen, load it, compare, read it, and then run it:

```sh
curl -fsSLO --proto '=https' https://github.com/Musqet-Rich/flux/releases/download/v3.0.0-rc.1/install.sh
shasum -a 256 install.sh
sh install.sh
```

The notes of the release have the SHA-256 that you should see. On Linux it may be `sha256sum install.sh`.

## If there is a box already

If `~/.fluxd` has a box in it, nothing is installed. You see what is in it, which worktrees have work that may be nowhere else, and a line for each way on, which is the same line with a word behind it:

- `| sh -s -- --keep-box` goes on with that box. Your chats and devices stay. This is offered only if this version can read it.
- `| sh -s -- --set-aside` moves it into a folder beside it and begins as a new one. Nothing is deleted, and the worktrees stay where they are. Afterwards you let in your devices again. To go back, stop fluxd and type `fluxd data back`. Where it runs as a service, launchd would start it again, so type `fluxd service remove`, `fluxd data back` and `fluxd service install`, one after the other.

Neither is done while a fluxd runs on that box. Stop that one first. If it is the service of a fluxd whose program is gone, the script says what to type.

On a Mac the service keeps its data folder. If its file is still there and `FLUXD_DATA` is not set in your terminal, the script looks at that folder and not at `~/.fluxd`.

## A box that cannot update itself

Type `fluxd update` first. If fluxd does not start any more, or says "Install fluxd again", take the line of the newest release and put the word behind it:

```sh
curl -fsSL --proto '=https' https://github.com/Musqet-Rich/flux/releases/download/v3.0.0-rc.1/install.sh | sh -s -- --keep-box
```

It checks the release, puts it in the place of what is there, and puts back the starter and the command if they are missing or damaged. Your chats, devices and worktrees stay. On a Mac the service is started again, so turns that run then end. The version that was in force stays beside it, for `fluxd update --back`, if it is whole. If not, the one before it does.

It changes nothing and says why if

- the release is older than what the box had, or cannot read its data,
- an update is under way, or a fluxd runs on the box that is not its service,
- there is a file in the way that is not from an installer, or the program was not put there by one.

If the newest release cannot read your data, take the line of the version you had, and then type `fluxd update`. The script names that line if it can.

If nothing says any more which version was in force, it says so and goes on, as the release may then be older than what you had.

## What it makes

| What                               | Where                                             |
| ---------------------------------- | ------------------------------------------------- |
| The program                        | `~/.local/share/fluxd`                            |
| The command `fluxd`, a link to it  | `~/.local/bin/fluxd`                              |
| The service, on a Mac              | `~/Library/LaunchAgents/me.fluxagent.fluxd.plist` |
| Your data, made at the first start | `~/.fluxd`, or the folder that `FLUXD_DATA` names |

It changes no file of your shell. If `~/.local/bin` is not on your PATH, it says which line to add. It installs nothing into a folder that is a link or that others can write in, and says which one it is.

`fluxd service status` shows how the service does.
