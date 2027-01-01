# The relay as a container

One image with the relay and the app it serves. It keeps nothing: it can be stopped, thrown away and started again at any time. Then every connection ends, and boxes and apps connect again by themselves within seconds.

## Make it

```
corepack pnpm run build:release
corepack pnpm run build:image --tag flux-relay-v3
```

It needs Docker 28.0 or later. An older one does not know the modes of the files as the Dockerfile has them, and stops there. `build:image` starts the built relay for a moment, asks it for its version and commit, and gives both to `docker build`; whatever is typed after it goes there too. So the labels say what is inside, and nobody has to type it. Nothing is installed or built in the image: it is Node's own image, taken by its digest, and copies of `relay.mjs`, `licences.txt` and the built app. So all that is in it can be compared with a build of the same commit.

The base changes only when somebody changes its line in the Dockerfile, also for repairs in Debian or Node. Tag and digest change together, and the tag names the Node of `.node-version`, or `pnpm run e2e:image` fails. `docker buildx imagetools inspect <image>:<tag>` shows the digest.

The tag of a candidate has the release workflow make the image and push it as `ghcr.io/musqet-rich/flux-relay-v3:<version>`, for linux/amd64 and under no other name. `scripts/release/check-image.ts` then reads it at the registry, without Docker and without starting it, and holds all of it against a build of the same commit: its lower layers are those of the base, the files above are the built ones and nothing else, the settings are those of the Dockerfile, and the labels name the version and commit that the built relay says at `/healthz`. It gives the digest that this is true of. It takes an image only in one of the two exact forms in which Docker writes one (`manifest-forms.ts`), and no mixture of them, and refuses whatever it does not know, since Docker could read that in another way. It reads as anybody can, so the package has to be public. A new one may not be: then its owner changes that once in the settings of the package, under "Danger Zone", and the signing says where. GitHub does not let a public package be made private again. The settings are written out a second time in `relay-image-settings.ts`: change them there too, or `pnpm run e2e:image` fails.

## Run it

It is made to be **behind a proxy that has HTTPS**, and it believes that proxy about who is calling. The proxy and the container share a network, and only the proxy has open ports.

**Do not publish its port to a network.** The relay believes `X-Forwarded-For` only on a connection from this machine or from a private, shared (`100.64.0.0/10`) or link-local address, as a proxy beside it has. Whoever comes straight from the internet is counted by their own address, whatever they say. **That does not help where Docker hands the connection on from an address of its own,** as on a Mac and in some set-ups with IPv6, nor against somebody in the same private network. They can choose what they are counted as, and so get around the limits for each address.

A proxy that reaches the relay from a public address is not believed, so all behind it count as one address and share one limit. Let it come through a private network or a VPN.

```
docker run --detach --name flux-relay-v3 --network <the proxy's network> \
  --restart unless-stopped \
  --memory 768m --memory-swap 768m --cpus 1 --pids-limit 64 \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  <image>@sha256:<digest>
```

It listens on port 8797, does not run as root and needs no disk to write on. Take it by digest, as a tag can be moved: the notes of the release name the image with the digest that was compared with the build.

| Variable            | In the image | What it is                                                                                                                         |
| ------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `FLUX3_RELAY_HOST`  | `0.0.0.0`    | The address it listens on, as an IP address. Outside a container `127.0.0.1` if not set                                            |
| `FLUX3_RELAY_PORT`  | `8797`       | The port                                                                                                                           |
| `FLUX3_TRUST_PROXY` | `1`          | Whether the last address in `X-Forwarded-For`, from a proxy nearby, is the client. Without it all behind the proxy share one limit |
| `FLUX3_APP_DIR`     | `/flux/app`  | The built app                                                                                                                      |

**Which build runs** is in the answer at `/healthz` (version and commit), in the labels `org.opencontainers.image.version` and `.revision`, and in what the health check printed (`docker inspect`). Docker asks `/healthz` every 30 seconds and says `unhealthy` after three failures. It does not restart the container for that.

## What the proxy has to do

1. **HTTPS, and pass WebSockets on.** Without HTTPS a phone keeps no key.
2. **Put the address of the client at the end of `X-Forwarded-For`.** Caddy and Traefik do so by themselves. If there is another proxy in front of yours, all its clients count as one, unless yours is told to trust it.
3. **Add `Strict-Transport-Security`.** The relay does not send it, since it does not know whether there is HTTPS. With it a browser never tries the address without HTTPS again, for a year.
4. **Leave the other headers alone.** The relay sends its own, such as the `Content-Security-Policy`.

Caddy, the whole file:

```
relay.example.com {
	header Strict-Transport-Security "max-age=31536000"
	reverse_proxy flux-relay-v3:8797
}
```

Traefik, as labels of the container, beside those that name its router:

```
traefik.http.middlewares.flux-hsts.headers.stsSeconds=31536000
traefik.http.routers.<router>.middlewares=flux-hsts
```

A router has one label `middlewares`. If there is one already, as a hosting panel may write it, put `flux-hsts` at its end after a comma: a second label of that name takes the place of the first.

To see that it is there: `curl -sI https://relay.example.com | grep -i strict-transport`.

## The limits

They keep the relay from taking the server's memory and processor from what else runs there. The numbers were tried by filling a container on one machine (December 2026):

| What it held                                                                                             | Most memory   | It went on answering |
| -------------------------------------------------------------------------------------------------------- | ------------- | -------------------- |
| 5,000 guests that say nothing                                                                            | 117 MB        | yes                  |
| As much waiting as the relay allows (256 MiB, [2-messages-versions](design/2-messages-versions.md), 2.2) | 441 to 456 MB | yes, within 0.1 s    |
| One processor busy with callers who ask to host a room                                                   | 167 MB        | yes, within 0.4 s    |

768 MB leaves room above that. **What is not held by the relay's own ceiling** is a message of which only a part has come: up to 1 MiB for each open connection, a known limit of the design. About 730 of them are enough to reach the 768 MB. That is six addresses, each with the 128 connections it may have, and nobody has to be paired for it. Then the container is ended and started again, which took about a second, and everybody has to connect anew. Whoever does it again and again keeps the relay from working. Nothing is lost but connections, and nothing else on the server is touched. That needs `--restart`, and `--memory-swap` at the same number, or it would go on into the server's swap.
