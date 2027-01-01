import type { Bytes, Channel, Pair, V2Protocol } from './v2-protocol.ts';
import type { V2Line } from './v2-line.ts';
import { utf8 } from './utf8.ts';

const joined = '{"type":"host_joined"}';

// The two hellos of V2, after which all is sealed.
export const v2Greet = async (
  { protocolVersion, base64url, frame, handshake, room, createChannel }: V2Protocol,
  { keys, boxPub }: { readonly keys: Pair; readonly boxPub: Bytes },
  socket: WebSocket,
  line: V2Line,
): Promise<Channel> => {
  const once = await handshake.generateKeyPair();
  const nonceD = handshake.nonce();
  const helloD = utf8.json({
    v: protocolVersion,
    devPub: base64url.encode(keys.publicKey),
    devEph: base64url.encode(once.publicKey),
    nonceD: base64url.encode(nonceD),
  });
  // The daemon that was started a moment ago may not be there yet. Then the relay says so, and drops
  // the hello.
  const hello = async (): Promise<Bytes> => {
    socket.send(frame.encode({ kind: frame.kind.handshake, payload: helloD }));
    return answered();
  };
  const answered = async (): Promise<Bytes> => {
    const answer = await line.next();
    if (typeof answer !== 'string') return answer;
    // It came just before the hello, which the relay then handed on, so the answer is on its way.
    if (answer === joined) return answered();
    await line.until(joined);
    return hello();
  };
  const helloB = new Uint8Array(frame.decode(await hello()).payload);
  const reply = JSON.parse(utf8.text(helloB)) as { boxEph: string; nonceB: string };
  const derived = await handshake.derive({
    role: 'device',
    staticPrivate: keys.privateKey,
    staticPeerPublic: boxPub,
    ephemeralPrivate: once.privateKey,
    ephemeralPeerPublic: base64url.decode(reply.boxEph),
    nonceD,
    nonceB: base64url.decode(reply.nonceB),
    transcript: { helloD, helloB },
  });
  const fingerprint = await room.fingerprint(keys.publicKey);
  return createChannel({ keys: derived, fingerprint });
};
