import { SecureError } from './secure-error.ts';

// Raw deflate (RFC 1951) by the streams of the platform.

const collect = async (stream: ReadableStream<Uint8Array>): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await new Response(stream).arrayBuffer());

const streamOf = (data: Uint8Array<ArrayBuffer>): ReadableStream<Uint8Array<ArrayBuffer>> =>
  new Blob([data]).stream();

const deflate = (data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> =>
  collect(streamOf(data).pipeThrough(new CompressionStream('deflate-raw')));

// A few bytes can unpack to a thousand times as many. So it is counted while it unpacks, and
// stops at the first piece above `most`.
const inflate = async (
  data: Uint8Array<ArrayBuffer>,
  most: number,
): Promise<Uint8Array<ArrayBuffer>> => {
  let size = 0;
  const counted = new TransformStream<Uint8Array, Uint8Array>({
    transform: (piece, controller) => {
      size += piece.length;
      if (size > most) throw new SecureError('too_long');
      controller.enqueue(piece);
    },
  });
  const unpacked = streamOf(data).pipeThrough(new DecompressionStream('deflate-raw'));
  try {
    return await collect(unpacked.pipeThrough(counted));
  } catch {
    // A platform may wrap the error of a stream in one of its own.
    throw new SecureError(size > most ? 'too_long' : 'bad_frame');
  }
};

export const compression: { deflate: typeof deflate; inflate: typeof inflate } = {
  deflate,
  inflate,
};
