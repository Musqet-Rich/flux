// The version of the handshake, the encryption and pairing together (2-messages-versions, 2.1
// item 3). It is apart from `protocolVersion` so that a flaw in one of the three can be mended
// within 3.x. It starts at 3, a number no V2 handshake carries.
export const handshakeVersion = 3;
