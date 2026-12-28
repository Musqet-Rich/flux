import type { Message, Requests } from '@flux/protocol';
import { commands } from '@flux/protocol';

type Order = Requests['command.send']['params'];
type Piece = Requests['detail.get']['result'];

// Of the text as an entry holds it, in bytes. An entry takes 256 KB, with the rest of it.
const longest = 200_000;
const pieceSize = 100_000;

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

const cut = (text: string): string => {
  const size = bytes(JSON.stringify(text)).length;
  if (size <= longest) return text;
  // Never between the two halves of one sign.
  const shorter = text.slice(0, Math.floor((text.length * longest) / size));
  return cut(shorter.replace(/[\uD800-\uDBFF]$/u, ''));
};

// The texts that did not fit in an entry, whole (1-log, 2.2).
export class LongTexts {
  readonly #whole = new Map<string, Uint8Array>();

  // The command as it goes in the log, with the text of its message cut if it is too long.
  shorten(order: Order): Order {
    const { name, args } = order;
    if (name === 'session.open' && commands.understands(name, args)) {
      return { ...order, args: { ...args, message: this.#cut(args.message) } };
    }
    if (name === 'session.send' && commands.understands(name, args)) {
      return { ...order, args: { ...args, message: this.#cut(args.message) } };
    }
    if (name === 'queue.edit' && commands.understands(name, args)) {
      return { ...order, args: { ...args, edited: this.#cut(args.edited) } };
    }
    return order;
  }

  // One piece from byte `from`, if there is such a text.
  piece(id: string, from: number): Piece | undefined {
    const whole = this.#whole.get(id);
    if (whole === undefined) return undefined;
    const letters = Array.from(whole.subarray(from, from + pieceSize), (one) =>
      String.fromCodePoint(one),
    );
    const data = btoa(letters.join('')).replaceAll('+', '-').replaceAll('/', '_');
    return { data: data.replace(/=+$/u, ''), size: whole.length };
  }

  #cut(message: Message): Message {
    const text = cut(message.text);
    if (text === message.text) return message;
    const id = crypto.randomUUID();
    this.#whole.set(id, bytes(message.text));
    return { ...message, text, whole: id };
  }
}
