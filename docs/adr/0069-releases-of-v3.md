# 0069: Releases of V3: a signed manifest, checked before anything is used

Status: accepted, 2026-12-31. Takes up what 0065 § 6 left open. Follows 0021 and 0022, V2's decisions, where nothing else is said here.

## Context

V3 is to run every day beside V2, as release candidates first. A box fetches a release over the internet and then runs it with everything the operator can do. From 3.0.0 on, how a box finds, checks and unpacks a release cannot change any more, or a 3.0 box could no longer update itself (2-messages-versions, 2.1 item 10).

## Decision

1. **Versions.** A release is `3.1.0`, a candidate `3.1.0-rc.2`, and the tag has a `v` in front. Nothing else is a version of a release. Candidates are always prereleases at GitHub, but a box never goes by that mark: whether something is a candidate is in the signed version. A box goes on only to a newer version of the same major version, as only 3.x is promised to fit 3.x, and says why if it does not. A later 3.x can loosen that; a box that is out there can never be made stricter. A released one goes only to releases, a candidate only to later ones of its own line or to a release.
2. **V2 and V3 share the release keys,** by the operator's decision. fluxd holds the same three Ed25519 public keys as a constant, one live and two spares, and takes a release that any one of them has signed. No variable, setting or file adds a key; a rehearsal with others is another build.
3. **The signed words keep their releases apart.** What V3 signs is the text `flux-v3 release`, a zero byte, and the manifest byte for byte. V2 signs its manifest alone. So V2 finds no good signature over a manifest of V3; served the words and the manifest together, it finds a good one and then no JSON. The other way round, a manifest of V2 begins with `{` and so never with V3's words. The words never change. The signature is published as one line of base64.
4. **The operator signs,** in a terminal of their own, after the build has been compared. No session signs, and no private key is ever in CI, in this repository or in a test.
5. **The manifest** is JSON of at most 64 KB: `product`, which is `fluxd`, `version`, `commit`, `date`, `rcFormat`, `node`, the lowest version that will do, and for each of the `files` its `name`, `size` and `sha256`. There are at most 32 files, each of at most 32 MB (33,554,432 bytes), with a name of at most 64 letters. It is published beside the files as `manifest.json`, and its signature as `manifest.json.sig`, so no file has one of these names.
6. **The order of the check** is: size, signature over the bytes as they came, then reading those same bytes, then the version against the one asked for, and at last each file against its size and hash. Whatever is odd is refused: a field or a file named twice, no files, a file that the manifest does not name, a hash in capitals. A name is small letters, digits, dots and hyphens, so none leads out of its folder.
7. **A later release can say more.** A box passes over a field it does not know, and takes a file it does not know if `fluxd.mjs` is there too. It still has to keep to the limits of point 5, or every older box refuses it. Whoever makes a release is held to the exact list of files instead. No file is ever called like one of V2's. Nothing runs a file because it is there: only `fluxd.mjs` is started.
8. **`rcFormat` is raised only if it cannot be avoided,** and the operator is told first. A raised one means an empty list and pairing again. Everything in the data folder is then set aside, into a folder beside it, except `worktrees` and `files`, which stay where they are, as the repos point to the worktrees by path.
   - The file `data-format` in the data folder says with which `rcFormat` its data was written. Data without it is of format 1.
   - A start that finds data of an earlier format sets it aside by itself, says where it is, and begins as a new box. Nothing is deleted. Data of a later format is left alone, and the start is refused.
   - With fluxd stopped, `fluxd data aside` does the same by hand, and `fluxd data back` puts back the last box that this fluxd can read. The one that was there until then is set aside in its turn. `fluxd data` shows what there is.
   - A move that is cut off is finished by the next start, before any box is opened. One that fails on the way out is undone, and the box starts as before.
   - Where the data folder is a disk of its own, or nothing can be made beside it, the box is not set aside and a start on earlier data is refused. The operator then moves all but `worktrees` and `files` elsewhere by hand, or goes on with the fluxd that wrote it.
9. **If a key is lost or copied,** the next release is signed with another of the three and carries a new list without it. The list is shared, so it changes for both versions. A box that has taken it no longer trusts the old key. One that has not still does, so it is updated at once, or installed anew if somebody else may have the key. If all are gone, every box is installed anew.

## Consequences

1. `apps/fluxd/src/release/` makes, signs and checks a manifest with what Node has. No library.
2. `examples.json` and `reserved-names.json` in `apps/fluxd/test/fixtures/release/` have signed releases, good and bad. Every program that checks one, the installer too, is held to all of them.
3. Tests give releases of V3 to V2's own code of 2.0.3, and releases of V2 to fluxd, with a key that both trust, with each other's file names and with higher versions. Each refuses the other's.
4. Who signs has to be there for each release. Nothing can be published by a tag alone. The tag of a candidate makes a draft without a signature (`.github/workflows/release.yml`).
5. A box can go back past the release that dropped a key, and then trusts that key again. Closing that needs a memory outside the release, before others than the operator run V3.
6. A box that is put back has the member list of the day it was set aside, so a device that was removed since is a member again. The command says so.
7. What was set aside stays until the operator deletes it, with the key and the chats of that box in it.
8. The signature says who made a release, not that it works. A bad one is taken back at the box's terminal.
