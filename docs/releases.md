# Flux releases: cutting, signing and publishing

Status: v2, 2026-08-30. Spec: ADR 0021 (releases and versioning), ADR 0022 (the signed bundle).
A release is one git tag `vX.Y.Z`. CI builds and drafts; the operator signs offline and publishes;
Coolify redeploys the relay image. This page is the runbook plus the manifest format. Once a release
is published, a daemon updates itself from the PWA: Settings shows **Update daemon to X.Y.Z** when the
box is behind, and the box fetches that release, verifies it, swaps its files and restarts (ADR 0022,
architecture.md § Self-update).

## Install a daemon on a box

To stand up a daemon on a fresh box from the latest signed release, one line:

```sh
curl -fsSL https://raw.githubusercontent.com/Musqet-Rich/flux/main/scripts/install.sh | sh
```

`scripts/install.sh` downloads a release's five assets, then **verifies the ed25519 signature over
the manifest bytes and every file's SHA-256 against the trusted keys before it places or runs a
single byte** (the same check the daemon's self-update makes; the trusted keys are copied verbatim
from `apps/daemon/src/update/trusted-keys.ts`). It also stops when the signed version is not the one
asked for, or the one GitHub names as the latest. Only on success does it place the three `.mjs` into
`~/.flux/bin` (override with `FLUX_INSTALL_DIR`), write a `flux` launcher and link it onto `PATH`
(a dir already on `PATH` and writable, else `~/.local/bin`), and run `flux service install` to set
up the supervisor. Prerequisites are Node 24.11+ and `curl`. Override the target with `FLUX_VERSION`,
or the source repo with `FLUX_RELEASE_REPO`. The daemon connects to the public relay by default
(`defaultRelayUrl` in the daemon), so there is nothing to configure: start the service and pair a
device (`flux pair`). To self-host, set `FLUX_RELAY_URL` before installing so `service install`
bakes it into the supervisor.

## The bundle

A daemon release is not an archive. It is the raw `.mjs` files `tsdown` emits into `apps/daemon/dist`
(`index.mjs`, `flux-mcp.mjs`, `flux-pi-extension.mjs`, ~200 KB total), a `manifest.json` describing
them, and a detached signature over the manifest bytes. Swapping a release is swapping those files;
its integrity is the signature plus the per-file hashes.

### Adding a bundle file

Don't, without a migration. Every released daemon downloads exactly these three files and refuses
a manifest that lists any other set (`fetch-release.ts`, `verify-manifest.ts`), so a release with
a fourth file fails self-update on every installed box as a bad download. New code that runs as
its own process goes inside an existing file behind a flag instead: the manager tools are
`flux-mcp.mjs --manager` (ADR 0025). `test/built-daemon.test.ts` pins the set.

## The manifest

`manifest.json` describes one release: its version and the SHA-256 of each file it ships.

```json
{
  "version": "1.2.3",
  "files": [
    { "name": "index.mjs", "sha256": "<hex>" },
    { "name": "flux-mcp.mjs", "sha256": "<hex>" },
    { "name": "flux-pi-extension.mjs", "sha256": "<hex>" }
  ]
}
```

Each `sha256` is the lowercase hex SHA-256 of that file's bytes.

## What is signed

The signature is a **detached ed25519 signature over the exact bytes of the `manifest.json` file** —
there is no canonical-JSON step. The signer serialises the manifest once, writes those bytes, and
signs them; the verifier reads those same bytes and verifies them. The signature artifact is
`manifest.json.sig`: the raw 64-byte signature, base64-encoded.

Because the signature covers the version and every file hash, a daemon runs only bytes an offline key
signed: a tampered file fails its hash, and a tampered manifest fails the signature. The daemon trusts
a fixed **set** of three ed25519 public keys (`apps/daemon/src/update/trusted-keys.ts`) and accepts a
manifest signed by any one of them — one live signer, two offline spares (ADR 0022).

CI writes the manifest but never holds the key: the release workflow runs `scripts/sign-release.mjs`
in its `--manifest-only` mode, which writes `manifest.json` and no signature. The operator's
`scripts/sign-and-publish.mjs` builds the same files and manifest again, stops unless they are those
exact bytes, and signs them. Both the CI manifest
and the operator's signature go through one serialisation (`apps/daemon/src/update/build-manifest.ts`),
so they always cover byte-identical manifest bytes.

## Runbook

The operator will forget between releases. Follow these steps in order.

### Prerequisites (once)

1. **Signing key in the macOS Keychain.** The offline ed25519 private key (ADR 0022 § key handling)
   is stored as a generic password named `flux-release-signing`, set so that macOS asks for the
   keychain password at every read. Load a PEM you already hold with (`-T ''` lets no program read it
   unasked):

   ```sh
   security add-generic-password -s flux-release-signing -a "$USER" -T '' -w "$(cat release-key.pem)"
   ```

   Then, in Keychain Access, open the item's **Access Control**: choose "Confirm before allowing
   access", tick "Ask for Keychain password", and leave the list of applications empty. An item that
   is there already is changed in the same place. (Not tried: these steps and the prompt itself are
   the operator's; the tests use a stand-in for the Keychain.)

   `scripts/sign-and-publish.mjs` reads it back with
   `/usr/bin/security find-generic-password -s flux-release-signing -w`. Keep the PEM offline (a
   hardware token or an encrypted volume); the Keychain copy is the working convenience. To sign with
   a spare key from a PEM file instead of the Keychain, pass `--key <path-to-pem>`.

2. **`gh` authenticated.** `gh auth login` as an account with write access to `Musqet-Rich/flux`
   releases. The scripts and the workflow both drive the `gh` CLI.
3. **The pinned Node, with corepack.** The Node version in the tag's `.node-version` (`nvm install`
   in the checkout). The script builds the release itself and refuses to run on another.
4. **Coolify pointed at the image.** Coolify pulls `ghcr.io/musqet-rich/flux-relay` and is set to
   redeploy on a new tag (or the operator clicks redeploy). The relay holds no state (ADR 0003), so
   a redeploy is safe at any time.

### Cut a release

1. **Bump the version and name the what's new.** Set the root `package.json` `version` to `X.Y.Z`,
   rename the `Unreleased` section of `apps/daemon/src/help/whats-new.ts` to `X.Y.Z` (read its
   bullets over: they are what the release notes, `flux help` and every agent after the update will
   see), and commit both together. The build stamps the version into the daemon, and the workflow
   refuses to run if it disagrees with the tag or has no what's-new section for it.
2. **Tag and push.**

   ```sh
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```

3. **Wait for the `release` workflow to go green.** On the `vX.Y.Z` tag it builds every package,
   drafts a GitHub Release whose notes open with the version's what's-new section (§ What's new)
   ahead of GitHub's generated list of PRs, carrying the three daemon `.mjs` files and `manifest.json`, and pushes
   `ghcr.io/musqet-rich/flux-relay:X.Y.Z` and `:latest`. The release is a **draft** — it has no
   signature yet, so it is not public.
4. **Sign and publish.** One command, in your own terminal, from a checkout that has the tag:

   ```sh
   nvm use "$(git show vX.Y.Z:.node-version)"
   node scripts/sign-and-publish.mjs vX.Y.Z
   ```

   It checks that the tag is the same commit here and on GitHub, builds it in a clean checkout, and
   compares every file and the manifest with the draft, byte for byte. It shows the version, the
   commit and the hashes. Only then does macOS ask for your keychain password, once: type it and
   press **Allow**, never **Always Allow**, which would end the asking. There is no time limit. The
   script checks that the key is one the daemons trust, signs the manifest it built, uploads the
   signature, reads the draft back and compares again, and publishes.

   Any difference, a cancelled prompt or a wrong password stops it with a reason and a non-zero exit;
   before the upload nothing has changed on GitHub, and the command can be run again. **If the files
   differ, do not sign**: find out why the build did not repeat. Add `--key <path-to-pem>` to sign
   from a PEM file instead of the Keychain.

5. **Redeploy the relay.** In Coolify, redeploy the relay service (or let it auto-pull) so the relay
   and the PWA baked into the image both move to `X.Y.Z`.

### Verify

The published release has **five** assets: the three daemon files (`index.mjs`, `flux-mcp.mjs`,
`flux-pi-extension.mjs`), `manifest.json`, and `manifest.json.sig`. The daemon's update path
fetches these, checks each file's hash against the manifest and the signature against the trusted
key set (`apps/daemon/src/update/verify-manifest.ts`), and runs the bundle only when all of that
passes.

After publishing, prove the release without installing it. From an installed daemon (or a fresh
box) run:

```sh
flux update --check
```

It discovers the newest published release (`releases/latest`, drafts and prereleases excluded),
fetches its five assets and verifies every file hash and the signature against the trusted keys —
exactly what a self-update would check — and prints `current`, `latest` and the verify result
(`verified ✓` or `not verified: <reason>`). It NEVER installs and NEVER runs the fetched bytes. The
PWA's Settings screen does the same over the wire (`daemon.checkUpdate`) when it opens, and only
offers **Update to X.Y.Z** once that verify has passed. This is the recommended confidence step
before self-updating: if `flux update --check` does not say `verified ✓` against the real published
release, do not roll it out.

## What's new

`apps/daemon/src/help/whats-new.ts` (ADR 0051) is the one maintained list of what changed in each
version, for agents and the operator: a few short, plain bullets per version, newest first, in
British English with no em-dashes. It ships inside the daemon, so the box reads it offline:
`flux help` has a "What's new" topic (the running version and the three before it), and the message
each session gets after a self-update ends with what is new since the version it replaced, at most
five bullets.

- **Every PR** that changes what an agent or the operator sees adds a bullet under the
  `Unreleased` section at the top (add the section if the last release renamed it away). Say what
  changed for the reader, not how.
- **Every release** renames `Unreleased` to the version in the bump commit (§ Cut a release).

The release notes template is that section, then GitHub's generated list:

```md
## What's new

- <bullet>
- <bullet>

<GitHub's generated "What's Changed" list>
```

A prerelease tag (`vX.Y.Z-rc.N`) needs no section of its own: it reads the `X.Y.Z` section if
one exists, else `Unreleased`, so an rc is cut from main as it stands and the rename still happens
once, for the release proper. Its draft is marked a prerelease, so self-update and `flux update
--check` (which read `releases/latest`) never offer it, and the relay image is pushed under its
version tag only, leaving `latest` alone.

Pre-release numbers order as numbers from 1.7.0 on (`rc.10` above `rc.9`). An older daemon
compared them as text, but only between rcs of one version, and none of those were cut, so no box
is affected.

`node scripts/whats-new.mjs X.Y.Z` prints the section (`X.Y.Z-rc.N` the one it falls back to);
the release workflow runs it before it builds anything and **fails** when the version has no
section, so a release cannot go out without one. If that happens, rename the section, commit,
move the tag (`git tag -f vX.Y.Z` and `git push -f origin vX.Y.Z`) and the workflow runs again.
`whats-new.test.ts` keeps the file in shape in the gate: `Unreleased` first, versions newest
first, no empty section, no em-dash.

## Supervision

Self-update ends in a clean `process.exit(0)`; something on the box must restart the daemon into
the new code, and keep it always-on and start-on-boot besides (ADR 0022 § 6). Run `flux service
install` once per box; it detects the host and writes the right supervisor manifest, baking in the
running node binary, the installed `index.mjs`, the invoking user and the daemon's `FLUX_*`/`PATH`
environment. `flux service status` reports whether the manifest is installed and loaded, and `flux
service uninstall` reverses it. Run it from the installed daemon, not a source checkout: `flux
service install` refuses a daemon started with `node src/index.ts` (which has no runnable
`index.mjs` to supervise and cannot self-update anyway, ADR 0022 § 3).

- **Linux (systemd).** As root it writes a hardened `/etc/systemd/system/flux-daemon.service`
  (modelled on `deploy/flux-daemon.service`) and runs `systemctl enable --now flux-daemon`. Not
  root, it stages the unit under `$FLUX_DATA_DIR` and prints the exact `sudo cp` / `daemon-reload` /
  `enable --now` commands — nothing is escalated for you.
- **macOS (launchd).** It writes a per-user LaunchAgent at
  `~/Library/LaunchAgents/com.flux.daemon.plist` (`RunAtLoad` + `KeepAlive`) and `launchctl load`s
  it — no sudo. It runs while you are logged in, so the agents inherit your keychain, PATH and
  `claude`/`gh` logins. A **headless Mac** that must run before any login needs a root
  **LaunchDaemon** under `/Library/LaunchDaemons` instead; that runs at boot but loses your GUI
  login session and its keychain, so use it only when nobody logs in on the box.
- **No init system (a typical devcontainer).** It writes a restart-loop wrapper
  (`$FLUX_DATA_DIR/flux-daemon-run.sh`) and prints how to run it — under `nohup` or the
  container/compose restart policy. Without it, a bare daemon can still update but stays down after
  the update's exit until something starts it again.

## Signing outside the release flow

To sign a locally built `dist` directory directly — the same manifest and signature the flow
produces, in one step, with the private key on disk:

```sh
pnpm --filter @flux/daemon run build
node scripts/sign-release.mjs apps/daemon/dist X.Y.Z /path/to/release-key.pem
```

This writes `manifest.json` and `manifest.json.sig` into the directory. `scripts/sign-release.mjs`
is a thin wrapper over the daemon's `signManifest`, so the sign/verify roundtrip is covered by
`apps/daemon/src/update/verify-manifest.test.ts`, and its `--manifest-only` mode (the mode CI uses)
by `apps/daemon/src/update/manifest-only.test.ts`.
