# Flux

Give coding agents their own computer. Steer and review them from your phone.

Flux runs Claude Code, pi.dev and opencode on a box you control with permissions bypassed, and gives you a small, fast remote GUI: agent chat, diffs with line comments, a file browser, one tab per worktree, and notifications when an agent needs you. The connection is end-to-end encrypted through a blind relay that passes bytes it cannot read, hosted for you at `https://fluxagent.me` or self-hosted. No accounts, no third parties.

Three parts: the **relay** on a VPS behind Caddy (forwards encrypted frames, serves the web app), the **daemon** on the box (runs the agents), and the **PWA** on your phone or laptop.

- **Get started:** install the daemon with `scripts/install.sh` and point it at the hosted relay at `https://fluxagent.me`.
- **Run your own relay:** [`SELF_HOSTING.md`](SELF_HOSTING.md) deploys the relay and the daemon yourself.
- **Hack on it:** [`DEVELOPMENT.md`](DEVELOPMENT.md) — build, test, and the dev loop.
- **How it works:** [`docs/prd.md`](docs/prd.md), [`docs/architecture.md`](docs/architecture.md), [`docs/protocol.md`](docs/protocol.md), [`docs/engineering.md`](docs/engineering.md), [`docs/adr/`](docs/adr/).

Licence: MIT or Apache-2.0, at your option. See `LICENSE-MIT` and `LICENSE-APACHE`.

## Using Flux

Flux runs a daemon on your box that reaches the app through a relay, hosted for you at `https://fluxagent.me` or self-hosted ([`SELF_HOSTING.md`](SELF_HOSTING.md)). Once the daemon is running, everything below happens from the app in your browser.

### Pair a device

On the box, ask the running daemon for a pairing link:

```sh
sudo -u flux -i flux pair
```

That prints a QR code and the link it encodes, valid for ten minutes. On the phone, open `https://YOUR.DOMAIN`, tap **Scan QR code** (or paste the link), and accept the notification prompt when asked. Add the page to the home screen for a full-screen app; on iOS the home-screen install is also what enables push.

Pairing is per device — run `flux pair` again for each one. The gear in the app header opens **Settings**, which lists paired devices and revokes them; a revoked device is cut off at once and must pair again. The box can do the same from a shell with `sudo -u flux -i flux devices ls` and `flux devices rm <id>`; `rm` asks the running daemon so the device is cut off at once, and only edits the database (saying so) when no daemon is running.

### The session

Each session is one agent working in its own git worktree, shown as a tab. Chat with the agent, watch it think and run tools, and answer when it asks a question. When an agent spawns subagents, they get their own chats, reached from the strip under the toolbar. Sessions can be renamed, archived, or have their context cleared from the session menu.

### Changes and files

The **Changes** screen lists the worktree's changed files. Open a diff to read it and leave line comments, tick files to narrow a commit, and commit, push, or open a PR (**Open PR** runs `gh` on the box). The **Files** screen browses the whole worktree — walk the tree, open any file, and edit it in place with an optimistic-concurrency check, not just the files that changed.

### Preview

The **Preview** tab, beside Changes and Files, shows a page the agent's dev server is serving, framed inside Flux. Flux never reaches the box's `localhost` (`docs/adr/0038`, `docs/adr/0044`): you give the tab an address from your own tunnel, and your browser loads it from there.

With the box and your phone or laptop on one tailnet, Tailscale Serve is the simplest tunnel. On the box, expose the dev server's port over https:

```sh
tailscale serve --bg --https=5173 http://localhost:5173
```

That serves it at `https://<box>.<tailnet>.ts.net:5173` with a real certificate. Open the Preview tab, paste that address and Save. Every paired device sees the same address for the session, and the bar shows its host and port, with Reload, Open in new tab and Edit.

- **"Blocked request" or "Invalid Host header":** the dev server checks the Host header. Add the `.ts.net` host to it, for example Vite's `server.allowedHosts: ['box.tailnet.ts.net']` or webpack-dev-server's `allowedHosts`.
- **An `http://` address** (a bare `http://box:3000` on the tailnet) cannot show inside Flux, since the app is https and browsers block the mixed content. The tab says so and Open in new tab still works. Serve it over https to frame it.
- **A blank frame:** some apps refuse to be framed (`X-Frame-Options` or a `frame-ancestors` CSP). Use Open in new tab.
- Hot reload's websocket goes over the same Serve address, so it works once the page loads.

### Settings

The Settings screen edits what the box lets you change while it runs: the repositories directory, the default **harness**, and which events send a push. Values that only the environment sets (relay URL, data dir, push subject, the `claude` binary) are shown read-only. Below that are the agent's global `CLAUDE.md` and `settings.json` from the flux user's `~/.claude`, edited as text; `settings.json` is refused unless it is a JSON object.

### Notifications

The daemon sends Web Push straight to the browser's push service, encrypted per RFC 8291 (`docs/adr/0013`). It fires when an agent needs you now (`flux_push`), or, if you turn them on, when it answers your message or goes idle after working. If you dismissed the permission prompt, the status bar offers **Enable notifications**. iOS needs the app installed to the home screen for push.
