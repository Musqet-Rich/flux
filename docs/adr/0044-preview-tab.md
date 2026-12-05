# 0044: A Preview tab frames a URL the operator supplies

Status: accepted, 2026-12-04. Amends ADR 0038 § Decision 1 (the "no third tab" point only). The design note is [docs/design/preview-tab.md](../design/preview-tab.md).

## Context

ADR 0038 decided that Flux does not preview the box's `localhost`: no tunnel in the relay, no proxy in the PWA, the operator's own tunnel or private network instead. Its Decision 1 also said "no third tab", so seeing the running app still meant leaving Flux for another browser tab, on a phone where switching apps loses the chat beside it.

None of 0038's reasons is about the tab itself. They are about who reaches the page: a service-worker proxy would run the app on the PWA's origin, and a relay tunnel would put the preview's plaintext through the relay. A tab that frames an address the operator already has, from Tailscale Serve, a Cloudflare tunnel or ngrok, does neither. The main case is a lane's dev server on the operator's tailnet, `tailscale serve --bg --https=5173 http://localhost:5173` giving `https://box.tailnet.ts.net:5173`, an https address with a real certificate.

## Decision

1. **0038 § Decision 1 becomes: "Flux does not reach localhost; a Preview tab may frame a URL the operator supplies."** No proxy in the PWA, no tunnel in the relay and no daemon fetch of the URL, as before.
2. **The URL lives on the box, per session**, set by the operator with `sessions.setPreview {session, url | null}`, logged as `session.preview` and carried as `SessionSummary.previewUrl`, so every paired device sees it. Only `https:` and `http:` URLs with a host are accepted, at most 2048 characters. An archived session refuses it. The daemon says it has the method with `hello.preview`, and a PWA hides the tab without it.
3. **Only the operator sets it for now.** An agent-facing tool that sets it after starting a server is a natural follow-up, not part of this decision.
4. **The tab is the session panel's third, after Changes and Files**, on the route `/s/<id>/preview`. The toolbar and header are unchanged.
5. **https frames; http is accepted, explained and offered in a new tab.** An https PWA cannot frame an http page (mixed content), so the tab says so in one line and keeps Open in new tab. A URL on the PWA's own origin is not framed either; a framed page that later navigates itself there is the case a `frame-ancestors` directive on the relay would close, a separate hardening.
6. **The frame is sandboxed**: `allow-scripts allow-same-origin allow-forms allow-popups allow-modals`, `referrerpolicy="no-referrer"`, no `allow` permissions and no `allow-top-navigation`. `allow-same-origin` gives the page its own origin, never the PWA's, which is the hazard 0038 rejected the service-worker route for.
7. **The relay's CSP gains `frame-src https:`.** The relay's header is the PWA's only CSP.

## Consequences

- The relay still forwards only ciphertext, and a self-hosted relay still needs no wildcard DNS or certificates. A self-hosted relay older than this change keeps `default-src 'self'`, so the frame is blocked there and Open in new tab still works.
- `frame-src https:` lets the PWA frame any https page. That matters only if an attacker can already inject markup into the PWA, and then only `'self'` scripts still run.
- A page that refuses to be framed (`X-Frame-Options`, `frame-ancestors`) gives the browser no signal the PWA can read, so Open in new tab is always in the bar, and the empty state says some apps refuse.
- Dev servers that check the Host header (Vite's `server.allowedHosts`, webpack-dev-server's `allowedHosts`) answer a `.ts.net` host with "Blocked request" until the host is added there. The empty state and the README say so.
- 0038's option 2, a relay tunnel, is still closed: reopening it still needs the new ADR 0038 § Decision 3 asks for.
