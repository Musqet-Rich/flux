# Release a candidate of V3

For the operator, and for an agent that helps. Every release so far is a candidate, such as `3.0.0-rc.1`. How releases are made and why is in [ADR 0069](adr/0069-releases-of-v3.md), and what the programs do is in [architecture.md](architecture.md).

- `<version>` is the version without a `v`, and `<commit>` the full commit of 40 signs. Put yours in their place, without the `<` and `>`.
- **Not tried yet** stands where nobody has done a step for real. Whoever does it first takes the mark away, or mends the step.
- An agent never signs, never asks the Keychain for anything, and changes no DNS and no server.
- **A number that was public once is never used again,** not even if the release was taken back after a minute: a box may have it. The next try has the next number.

## Before the tag

**Who:** an agent. **Do this:** make the commit to be released, in a pull request of its own into `v3`:

1. the `version` in the `package.json` at the root is `<version>`;
2. `scripts/release/notes/<version>.md` has the notes of this version: what is new, and the known limits. A version without notes of its own is refused, and so are notes that name another candidate: write "the version before". They may have no HTML and no word of `install.sh` or `guide.md`. The commit, the link to the guide of this version, the line that installs, the hash of the script and the relay's image are added by the signing.

**Then rehearse it.** Once it is merged, take the full commit that it has on `v3`, and push that one to a branch of its own. `--force` is right here, as the branch still has the commit of the last rehearsal:

```sh
git fetch origin v3
git push --force origin <commit>:refs/heads/v3-rehearsal
```

That starts two workflows on this commit: `rehearsal`, which plays a release, an update of the relay, and installing and removing fluxd on Linux, and `ci`. The part with the service on a Mac is not in `rehearsal`: it is the job `service (launchd on macOS)` of `ci`. Wait for both. Nothing else notices if nobody has rehearsed.

**You see:** both workflows are green on that very commit, with all their jobs, and so are the other trials that were agreed on for this version. **If not:** no tag. Mend it, and begin here again.

## 1. The yes, and the tag

**Who:** the operator says yes, in words that name the version and the full commit. **Keep that message: step 4 needs the commit from it.** Then an agent sets the tag:

```sh
git fetch origin v3
git tag v<version> <commit>
git push origin v<version>
```

**You see:** the run of the workflow `release` at `https://github.com/Musqet-Rich/flux/actions`.

**If the tag is at a wrong commit,** it stays there, and the next candidate takes the next number. GitHub has a rule for `v3.*`: such a tag can be made, and after that nobody can move or delete it. So look at the commit twice before you push. The signing does not rely on that rule, but on the commit that the operator types.

## 2. The draft and the image

**Who:** nobody, the workflow does it. It has three jobs: `build`, `draft` and `image`. **Not tried yet.**

**You see:** all three are green. Among the releases there is a draft called `Flux <version>` with the files `fluxd.mjs`, `install.sh`, `licences.txt`, `manifest.json` and `starter.sh`. Only who may write to the repository sees it, and nobody can install it, as it has no signature.

**If not:**

- **`build` fails:** its last lines say why, such as `There are no notes for` the version. If the commit is wrong, mend it, and take the next number. If it was GitHub or the network, press **Re-run failed jobs**.
- **`image` fails:** press **Re-run failed jobs** within a day. After that the files that it needs are gone. Then delete the draft, and press **Re-run all jobs**.
- **`There is a release for … already`:** look at that one first. Only if it says **Draft**, delete it on its page. Its tag stays. Then **Re-run all jobs**.

## 3. Make the image public

**Who:** the operator, **once and for all versions,** after the first image was pushed. **It cannot be undone:** GitHub does not let a public package be made private again. **Not tried yet.**

**Do this:** open `https://github.com/users/Musqet-Rich/packages/container/flux-relay-v3/settings`. Under **Danger Zone** press **Change visibility**, then choose **Public**.

**You see:** the page of the package says **Public**. **If the page is not there,** the image was not pushed: back to step 2.

## 4. Sign and publish

**Who:** the operator, on their own Mac, in a terminal window of their own. Never in a session of an agent: it refuses there. **Not tried yet.**

You need `gh`, signed in as somebody who may write to this repository (`gh auth status` says as whom), `nvm`, and the release key in the Keychain ([below](#the-release-keys)).

**Do this,** in a folder where there is no `flux-<version>` yet:

```sh
git clone --branch v<version> https://github.com/Musqet-Rich/flux.git flux-<version>
cd flux-<version>
nvm install "$(cat .node-version)"
node scripts/release/sign-and-publish.ts v<version> <commit>
```

**Take `<commit>` from your own yes of step 1. Never from this clone, and never from a page at GitHub.** The rule of step 1 keeps the tag in its place. If it was moved all the same, those say the wrong commit too, and nothing else would notice.

**You see,** in this order:

1. `Looking at v<version> at GitHub.`, then packages that are installed, and `Building the same commit here.`
2. `Reading the relay's image, all of it.`
3. The version, the commit, the hash of each file, and `The draft has exactly these files, and this image is made of the same build:`
4. `Type the version to sign it:` Read what stands above, then type `<version>`, without a `v`.
5. `macOS now asks for the password of your keychain.` Type it and press **Allow. Never press Always Allow:** then macOS would not ask the next time, and any program that you run could have the key.
6. `Loading everything back before it goes out.`
7. `It is out. Looking at all of it once more.`
8. `v<version> is published as a prerelease. The latest release is still` one of V2. The last line, `The relay:`, has the image with its digest, which step 6 needs. It is in the notes of the release too.

**If it stops,** it says why, and whether anything is public. You can type the same command again after a stop at any point: it goes on from what is there, and a release that is out by then is only looked at.

| It says                                                                                               | Do this                                                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `At GitHub v<version> is at …, not at …`                                                              | Compare what you typed with your yes. If they are the same, **sign nothing.** Then the tag was moved, which the rule of step 1 forbids, so find out how that could be. Or it was set at a wrong commit: then it stays, and the next candidate takes the next number |
| `These checks have not passed`                                                                        | Wait for those that still run. If one failed, look at it before anything else                                                                                                                                                                                       |
| `What GitHub has is not what was built here`                                                          | If it also says that this is another Node, type the `nvm install` line that it gives, and try again. If not, **sign nothing:** either the build is not the same everywhere, or somebody changed the draft                                                           |
| `The relay's image cannot be read`                                                                    | Step 3                                                                                                                                                                                                                                                              |
| `The Keychain gave no key: cancelled, or a wrong password`                                            | Type the same command again                                                                                                                                                                                                                                         |
| `That is a key that no box trusts`                                                                    | The Keychain has another key under that name: see [the release keys](#the-release-keys)                                                                                                                                                                             |
| `GitHub has other notes than those that were written here`                                            | Nothing was published. It shows the first line that differs. Type the same command again. If it is the same each time, GitHub changes something in the text: write that line in another way, which takes a new commit and the next number                           |
| `has no draft`, `has more than one release`, `is not marked as a prerelease` or `which is none of V2` | **Sign nothing.** Look at the page of the releases: what is there for this tag, and which one is the latest. Go on only once you know who made it so                                                                                                                |
| `It is public. Take it back now`                                                                      | [Take it back](#take-a-release-back) with the line that it gives                                                                                                                                                                                                    |

**Every check of the commit counts, not only those that a pull request needs.** A rehearsal that runs or has failed on it stops the signing with `These checks have not passed`. Pushing the branch `v3-rehearsal` also starts the usual checks a second time on that commit, and these count too. Wait for those that run. If one failed, see why first. If it was GitHub or the network, press **Re-run failed jobs**. If it was a fault in Flux, mend it: that takes a new commit, and a new rehearsal.

When it is published, delete the clone.

## 5. The name of the relay

**Who:** the operator, **once,** where the DNS of the domain is kept. **Not tried yet.** It can be done before step 4. Then the first release is public for less time without a relay.

**Do this:** add one record of the type `A` with the name `rc` and the address of the relay's server. The domain itself has the same one.

**You see,** after some minutes, that address:

```sh
dig +short rc.fluxagent.me
```

**If not:** look whether the record was saved as `rc` and not as `rc.fluxagent.me.fluxagent.me`. Do not begin step 6 before this works, or the proxy gets no certificate.

## 6. The relay in Coolify

**Who:** the operator. **Not tried yet:** what follows is from Coolify's documentation, so a field may be called a little differently. Why each setting is needed is in [relay-image.md](relay-image.md).

**First look at Servers, Proxy. It has to say Traefik. If it does not, stop here,** as the step about the header below is another one then.

**Do this:** make a new application of the type **Docker Image**, and set:

| Field                     | Value                                                                                                                                                                   |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Image Name**            | `ghcr.io/musqet-rich/flux-relay-v3`                                                                                                                                     |
| **SHA256 Digest**         | what stands behind `@sha256:` in the line `The relay:` of the release notes, **without `sha256:`**. If it is empty, Coolify looks for a tag `latest`, and there is none |
| **Domains**               | `https://rc.fluxagent.me`                                                                                                                                               |
| **Ports Exposes**         | `8797`                                                                                                                                                                  |
| **Port Mappings**         | empty. Anything here would open the relay to the internet beside the proxy                                                                                              |
| **CPU limit**             | `1`                                                                                                                                                                     |
| **Memory limit**          | `768m`                                                                                                                                                                  |
| **Memory and swap limit** | `768m`                                                                                                                                                                  |
| **Custom Docker Options** | `--read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 64`                                                                                           |
| **Healthcheck**           | off. The image has its own, and Coolify's needs a program that is not in it                                                                                             |

**Then the header.** Under the labels of the container, choose to manage them yourself. From then on Coolify does not mend them if you change the domain. Add this line:

```
traefik.http.middlewares.flux-hsts.headers.stsSeconds=31536000
```

Find the label that ends in `.middlewares` of the router for `https`, and put `flux-hsts` at the end of its value after a comma. If that router has no such label, add one, with the name of the router in place of `<router>`:

```
traefik.http.routers.<router>.middlewares=flux-hsts
```

Save, and press **Deploy**.

**You see,** at the terminal of the server, for the one container of this image:

```sh
docker inspect --format '{{.HostConfig.Memory}} {{.HostConfig.MemorySwap}} {{.HostConfig.NanoCpus}} {{.HostConfig.PidsLimit}} {{.HostConfig.ReadonlyRootfs}} {{.HostConfig.RestartPolicy.Name}} {{.HostConfig.PortBindings}} {{.Config.Image}}' <container>
```

```
805306368 805306368 1000000000 64 true unless-stopped map[] ghcr.io/musqet-rich/flux-relay-v3@sha256:…
```

`always` in place of `unless-stopped` is as good. **If one of the others differs, do not go on:** without a memory limit the relay could take the server from what else runs there, and without a restart it stays away after it was ended.

## 7. Look from outside

**Who:** an agent, or anybody, from another network than that of the server. **Not tried yet.**

```sh
curl -s https://rc.fluxagent.me/healthz
curl -sI https://rc.fluxagent.me | grep -i strict-transport
curl -s --max-time 5 http://rc.fluxagent.me:8797/healthz
```

**You see:** from the first, `"ok":true` with the version and the commit of this release. From the second, `strict-transport-security: max-age=31536000`. From the third, **nothing at all.**

**If not:**

- **The first gives an error about a certificate:** wait some minutes. If it stays, look at the proxy in Coolify, and at step 5.
- **The first gives another version:** the digest in Coolify is another one.
- **The second gives nothing:** the label of the header is not at the router that serves `https`.
- **The third answers:** the port is open. Empty **Port Mappings**, and deploy again.

## 8. Install it

**Who:** the operator, on the Mac, by the [guide](guide.md#install). **Not tried yet.**

**You see:** `fluxd <version> is installed and runs as a service.` Then `fluxd service status` finds all its programs, `fluxd pair` lets in your browser, and an agent answers in a new session. **If not:** the message says what is in the way. V2 is not touched by any of it, so go on with that one meanwhile.

## Each later candidate

[Before the tag](#before-the-tag), then steps 1, 2 and 4. Then:

1. **The relay,** by the operator: in Coolify put the new digest in, save, and press **Redeploy**. For a moment every connection ends, and apps and boxes connect again by themselves. **Not tried yet.** Then look from outside, as in step 7.
2. **Each box,** in the app or by `fluxd update`: [guide](guide.md#update).

If a candidate raises `rcFormat` (ADR 0069, point 8), an older box and a newer app refuse each other, and all devices have to be let in again. Its notes have to say so, and also what the way back does then: `fluxd update --back` puts back the box from before and sets the newer one aside, and a device that was removed since may be in again ([guide](guide.md#go-back)).

## The way back

- **A box:** `fluxd update --back` at its terminal. It works without the relay, without GitHub, and if the new version does not start.
- **The relay:** in Coolify put in the digest from the notes of the version before, save, and press **Redeploy**. It keeps nothing, so nothing is lost. **Not tried yet.**

The app comes from the relay, so it goes back with it. If the notes of a later candidate speak of the one that did not work, they say "the version before", as the number of another candidate is refused.

## Take a release back

**Who:** the operator, or an agent on their word.

```sh
gh release edit v<version> --repo github.com/Musqet-Rich/flux --draft=true
```

**You see:** the release is a draft again. Its line to install finds nothing, and no box is offered it any more. **Not tried yet.**

**It does not reach a box that has it already.** There, type `fluxd update --back`. Leave the tag where it is. **Do not type the command of step 4 for it again:** the good signature is still in the draft, so it would publish it without asking for the key. Instead mend what was wrong, and take the next number.

## The release keys

Both versions share the release keys; the signed words keep their releases apart. A box trusts any of three: one is used, and two are spares. Where the spares are is in your private note on the keys.

**The key in use** is an item of the Keychain called `flux-release-signing`, and the signing takes it from there and from nowhere else. How a key gets there, and how macOS is made to ask each time, is in V2's page on releases, under [Prerequisites](https://github.com/Musqet-Rich/flux/blob/main/docs/releases.md#prerequisites-once), point 1. Two things differ for V3:

- It has no `--key`. A spare has to become that item before it can sign.
- An item of that name may be there already. Keychain Access shows it. Delete it only if you mean to replace the key that is in it, and have that key somewhere else or never want it again.

**Not tried yet:** signing with a spare.

### A key is lost, or somebody else may have it

**Who:** the operator decides and signs. An agent makes the commits.

1. **Publish nothing with that key any more.**
2. Put a spare into the Keychain, as above.
3. Make a release **of V3 and of V2** with a new list of keys that leaves out the lost one. Both trust the same list, so one of them alone does not help. In V3 the list is `apps/fluxd/src/release/trusted-keys.ts`.
4. Sign both with the spare. Boxes take it, as they trust all three until then.
5. **If the key is only lost,** update every box at once. **If somebody else may have it, install every box anew** from the new release, with `--keep-box` ([guide](guide.md#a-box-that-cannot-update-itself)), and do not update it: a box with the old list still believes that key. The new release needs a higher number than any forged one that is known, as a box refuses whatever is below the highest version it ever had. If a box names a later version that you did not publish, do not take the line of that one, though it and the guide say so. Stop there: somebody else's program ran on that computer.
6. Do not go back past that release with `fluxd update --back`. The version before it trusts the old key again.

**If all three are gone,** no box can be updated any more. Make new keys and a release that has them, and install every box anew.
