# The relay and the app it serves, as one image (docs/relay-image.md). `pnpm run build:image` makes
# it from the files that are built, and asks the built relay for version and commit. It needs Docker
# 28.0 or later, for modes in letters.
#
# It only copies files that are finished. Nothing is installed or built in here and no command is
# run, so everything in the image is the base or can be compared with the build, byte for byte.

# The Node of .node-version, by digest: a tag can be moved to something else.
FROM node:24.20.0-bookworm-slim@sha256:ba849c60be29959425b8734d57b8b4b7d56f98edd9504c9af091d5281095a71e

# Without them the build stops: an image that does not say what it is cannot be told from another.
ARG VERSION
ARG COMMIT
LABEL org.opencontainers.image.title="Flux relay" \
      org.opencontainers.image.source="https://github.com/Musqet-Rich/flux" \
      org.opencontainers.image.version="${VERSION:?is missing}" \
      org.opencontainers.image.revision="${COMMIT:?is missing}"

# They belong to root and the relay does not run as root, so it cannot change itself or the app. The
# modes are given, or they would be those of the machine that builds.
COPY --chmod=u=rwX,go=rX relay/dist/relay.mjs relay/dist/licences.txt /flux/relay/
COPY --chmod=u=rwX,go=rX app/dist/ /flux/app/

# In a container 127.0.0.1 is the container itself, and the proxy is outside. It always runs behind
# one, so the limits for each address count by what the proxy says. Never publish the port to a
# network: Docker may hand such a connection on from an address of its own, and then a client can
# choose what it is counted as.
ENV FLUX3_APP_DIR=/flux/app \
    FLUX3_RELAY_HOST=0.0.0.0 \
    FLUX3_RELAY_PORT=8797 \
    FLUX3_TRUST_PROXY=1
EXPOSE 8797

# The user `node` of the base, by number, so that whoever runs it can see that it is not root.
USER 1000:1000

# What it prints is kept by Docker with the state, so `docker inspect` shows version and commit too.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --start-interval=1s --retries=3 \
  CMD ["node", "-e", "require('node:http').get({ host: '127.0.0.1', port: process.env.FLUX3_RELAY_PORT, path: '/healthz' }, (answer) => { answer.pipe(process.stdout); process.exitCode = answer.statusCode === 200 ? 0 : 1; })"]

ENTRYPOINT ["node", "/flux/relay/relay.mjs"]
