# Preview tab: design note

2026-12-04, for backlog B8. The four choices below were decided by the operator on 2026-12-04; ADR 0044 records the change to ADR 0038.

## What

A third tab, Preview, in the session panel beside Changes and Files (ADR 0033 § Consequences: "a third root would be a third tab"). It shows a URL the operator set for the session in an iframe, with Open in new tab always beside it. Flux does not reach the page: the URL is the operator's own tunnel or private network, as ADR 0038 decided (Tailscale Serve, a Cloudflare tunnel, ngrok). Typical use: the agent starts a dev server, the operator exposes it on their tailnet and pastes the `https://box.tailnet.ts.net:<port>` address once.

## What it is not

No proxy in the PWA, no tunnel in the relay, no daemon fetch of `localhost`. ADR 0038's reasons all stand. Only its "no third tab" point changes, so this ships with a short ADR (next free number) amending 0038 § Decision 1 to: "Flux does not reach localhost; a Preview tab may frame a URL the operator supplies."

## Choices

1. **Where the URL lives. Decided: on the box, per session.** One optional `previewUrl` on the session, set by an RPC (`sessions.setPreview {session, url|null}`), carried in the session summary, so every paired device sees it and a later agent tool could set it. A per-session value fits because each worktree runs its own dev server on its own port. Alternative: per device in local storage, PWA-only, no protocol change, set again on each device.
2. **Who sets it. Decided: the operator only, for now.** An agent-facing `flux_preview` tool (set the URL after starting a server) is a natural follow-up, not in this build.
3. **http URLs. Decided: accept, explain, offer the new tab.** The PWA is served over https, so the browser blocks an `http://` frame as mixed content; a bare Tailscale `http://box:3000` cannot show inside Flux. The tab says so in one line and keeps Open in new tab. `https:` URLs frame normally. Other schemes are refused at input.
4. **Placement. Decided: the panel strip only.** Preview is reached from the Changes / Files / Preview strip; the toolbar's single "Changes and files" button is unchanged, so the header is untouched. On a phone the strip already shows over Changes and Files (ADR 0033 amendment), so Preview is one tap from there.

## Behaviour

- **No URL set:** the tab shows a short explainer (what works: an https address from your own tunnel; link to the README section) and a URL field with Save.
- **URL set:** the iframe fills the pane; a thin bar above it shows the host, Reload, Open in new tab, and Edit. Reload re-assigns `src`.
- **The page refuses framing** (`X-Frame-Options`, `frame-ancestors`): the browser gives no reliable signal, so the bar's Open in new tab is the answer, and the empty-state text says some apps refuse to be framed.
- **Iframe attributes:** `sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals"`, `referrerpolicy="no-referrer"`, no `allow` permissions. `allow-same-origin` is safe here because the page has its own origin, never the PWA's (the reason ADR 0038 rejected the service-worker route does not arise). `allow-top-navigation` is left out so the preview cannot navigate the PWA away. A URL on the PWA's own origin is not framed (it opens in a new tab instead), so the address set is never the PWA's origin.
- **The route stays the source of truth** (ADR 0033 § 2): `/s/:id/preview`, a fourth panel route, deep-linkable, Back and close as for Changes.
- **Wide screen:** the iframe sits in the right pane, which is the case this is most useful for (a laptop watching the agent and the app side by side).

## Tailscale Serve

The main case: a lane's dev server on the shared tailnet, exposed with `tailscale serve --bg --https=<port> http://localhost:<port>`, giving `https://<box>.<tailnet>.ts.net:<port>`. That is https with a real certificate, so it frames under `frame-src https:` with no mixed-content block. Two things on the page's side can still stop it, and the empty state names both:

1. Dev servers that check the Host header (Vite's `server.allowedHosts`, webpack-dev-server's `allowedHosts`) answer a `.ts.net` host with "Blocked request"; add the host there.
2. Hot reload's websocket goes over the same Serve address (`wss://`), which the PWA's CSP does not govern (the frame has its own origin), so it works once the page loads.

## Relay change

The relay's CSP is `default-src 'self'; …`, so `frame-src` falls back to `'self'` and every external iframe is blocked today. Add `frame-src https:`. That lets the PWA frame any https page, which only matters if an attacker can inject an iframe into the PWA, and then `'self'` scripts are still the only ones that run. Relay and PWA ship together (ADR 0021), so there is no version skew; an older self-hosted relay simply shows the blocked-frame state, and Open in new tab still works.

## Protocol

- `sessions.setPreview {session: string, url: string | null} → {}`: `url` must parse as `https:` or `http:` with a host, at most 2048 chars; `bad_params` otherwise; `not_found` for an unknown session. Archived sessions refuse it like other writes.
- Modelled on `sessions.rename`: the daemon keeps the URL on the session row and logs a `session.preview {url: string | null}` event, so every device gets it on the live stream and on replay, and `SessionSummary.previewUrl?: string` (absent when unset) is folded from it like `title`. The row's `preview_url` is one nullable column added in place like `meter` (open-database.ts), so no migration; an older PWA ignores the unknown event type (forward-compat, P1).
- Feature-detected from `hello` (a `preview: true` flag), so a new PWA on an older daemon hides the tab.

## Tests

Protocol guard tests (100% coverage), daemon handler and persistence across restart, PWA: route parsing, tab strip with three tabs, empty state, http notice, iframe attributes, Open in new tab, Edit/clear, a daemon without the flag. Relay: the CSP header includes `frame-src https:`.

## Size

Roughly: protocol 40 lines, daemon 80, PWA 250 plus tests, relay 1, ADR and docs. One PR.
