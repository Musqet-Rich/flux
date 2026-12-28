// The version of the relay's envelope, the `v` of the first message a guest or a host sends
// (docs/design, 2-messages-versions, 2.2). Any 3.x talks to any 3.x, so it stays 3. The handshake
// inside has a version number of its own, `handshakeVersion`.
export const protocolVersion = 3;
