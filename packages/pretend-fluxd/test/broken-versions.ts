// Boxes that each break one promise, by spoiling what crosses the line. Not a test itself.
import { network } from '../src/network.ts';
import type { Broken } from './spoil.ts';
import { spoil } from './spoil.ts';

const { params, results, rows, entries, texts, isLive, command, later } = spoil;

const line: Broken[] = [
  {
    check: 'a box says hello first',
    toApp: () => (message) => (message.type === 'hello' ? { ...message, rcFormat: 0 } : message),
  },
  {
    check: 'an app of another format gets no answers',
    toBox: () => (message) => (message.type === 'hello' ? { ...message, rcFormat: 1 } : message),
  },
  {
    check: 'an unknown frame, topic or field is ignored',
    toBox: () => (message) =>
      message.type === 'wave'
        ? { type: 'req', id: 'wave', method: 'sessions.list', params: {} }
        : message,
  },
  {
    check: 'an unknown method is unsupported',
    toBox: () => (message) =>
      message.method === 'weather.get' ? { ...message, method: 'sessions.list' } : message,
  },
  {
    check: 'a question that makes no sense stops no other',
    toBox: params('session.page', (rest) =>
      typeof rest['session'] === 'string' ? rest : undefined,
    ),
  },
  {
    check: 'a large answer comes in parts of at most 256 KB',
    options: { partSize: 1_000_000 },
  },
];

const lists: Broken[] = [
  {
    check: 'the list has a line for a session, with what an app needs',
    toApp: rows((row) => ({ ...row, owner: network.attic })),
  },
  {
    check: 'the list says what the operator did with a session',
    toApp: rows((row) => ({ ...row, deleted: null })),
  },
  {
    check: 'the values in force come once each, and nothing about sessions or push',
    toApp: entries((all) => [...all, ...all]),
  },
  {
    check: 'the values say what each box is, and which are awake',
    toApp: results((result) =>
      result.boxes === undefined
        ? result
        : { ...result, boxes: result.boxes.map(({ box }) => ({ box, awake: false })) },
    ),
  },
];

const values: Broken[] = [
  {
    check: 'a changed value is in force, and goes to every app at once',
    toApp: (at) => (message) => (at === 1 && isLive(message, 'entries') ? undefined : message),
  },
  {
    check: 'a repeat of a change is answered and not written again',
    toApp: entries((all) => [...all, ...all]),
  },
  {
    check: 'the same value chosen again on purpose is written',
    toApp: results((result) => (result['stamp'] === undefined ? result : { stamp: 1 })),
  },
  {
    check: 'a late change is refused with the value in force',
    toApp: () => (message) =>
      message['ok'] === false
        ? { ...message, error: { code: message.error?.['code'], text: '' } }
        : message,
  },
  {
    check: 'a change keeps the fields that the app did not name or know',
    toApp: texts(/"glow":"green"/u, '"dim":1'),
  },
  {
    check: 'the box itself says when a session was put somewhere',
    toApp: rows((row) => (row.place ? { ...row, place: { ...row.place, at: 1 } } : row)),
  },
];

const orders: Broken[] = [
  {
    check: 'a command is written with who asked, as the box knows it',
    toApp: texts(/"by":"app:[\w-]+"/u, `"by":"app:${'x'.repeat(22)}"`),
  },
  {
    check: 'a command sent twice is done once, and its result comes again',
    toApp: (at) => (message) => (at === 1 && isLive(message, 'entries') ? undefined : message),
  },
  {
    check: 'a command that needs what the box lacks is refused as unsupported',
    toBox: params('command.send', (order) => ({ ...order, needs: [] })),
  },
  {
    check: 'a command that is too late is refused as expired',
    toBox: params('command.send', later),
  },
  {
    check: 'a cancel that comes too late says so and changes nothing',
    toApp: texts(/"inTime":false/u, '"inTime":true'),
  },
];

const pages: Broken[] = [
  {
    check: 'the pages of a session, newest first, leave nothing out',
    toApp: results((result) =>
      result['older'] === true
        ? { ...result, entries: result.entries?.toSpliced(3, 1) ?? [] }
        : result,
    ),
  },
  {
    check: 'after a break an app gets exactly what it has missed',
    toBox: params('session.page', (rest) => ({ ...rest, newer: false })),
  },
  {
    check: 'a box that holds less than an app has seen says that it is behind',
    toBox: params('session.page', (rest) => ({ ...rest, seen: {} })),
  },
];

const turns: Broken[] = [
  {
    check: 'text comes live, and then as a finished piece',
    toApp: () => (message) =>
      isLive(message, 'stream') && message.data?.['at'] === 12 ? undefined : message,
  },
  {
    // A slow turn, so that the piece is still being written when the second app opens it.
    check: 'an app that opens a session in mid-turn is first sent the piece so far',
    options: { pace: 20 },
    toApp: () => (message) =>
      isLive(message, 'stream') &&
      message.data?.['at'] === 0 &&
      (message.data?.text ?? '').length > 12
        ? undefined
        : message,
  },
  {
    check: 'an app that opens a session in mid-turn is told which tools are running',
    options: { pace: 20 },
    toApp: (at) => {
      let heard = at === 1 ? 0 : 1;
      return (message) => {
        if (isLive(message, 'tool')) heard += 1;
        return isLive(message, 'tool') && heard === 1 ? undefined : message;
      };
    },
  },
  {
    check: 'a turn begins with its message and ends with what it has read',
    toApp: texts(/"read":\["[^\]]+\]/u, '"read":[]'),
  },
];

const queue: Broken[] = [
  {
    check: 'what is queued is given in order, one a turn, each once',
    toBox: command('session.send', (order) => ({
      ...order,
      args: { ...order.args, mode: 'steer' },
    })),
  },
  {
    check: 'a steer goes into the turn that runs',
    toApp: texts(/"kind":"msg.user"(?=.*"This as well")/u, '"kind":"note"'),
  },
  {
    check: 'what waits can be edited, removed or sent now',
    toBox: command('queue.edit', (order) => ({ ...order, name: 'queue.now' })),
  },
  {
    check: 'stop ends the turn it names and no other, and holds the queue',
    toBox: command('session.stop', (order) => ({
      ...order,
      name: 'session.model',
      args: {},
    })),
  },
];

const steers: Broken[] = [
  {
    // Only the message that opened the turn.
    check: 'a steer is read once, also one that comes as its turn ends',
    toApp: texts(/"read":\["([^"]+)"[^\]]*\]/u, '"read":["$1"]'),
  },
  {
    check: 'a turn that opens takes all steers that wait, in order',
    toApp: texts(/"text":"S2"/u, '"text":"S4"'),
  },
];

const sleep: Broken[] = [
  {
    check: 'a question for a box that sleeps is refused as away, and for no box as not found',
    toBox: () => (message) => ({ ...message, to: undefined }),
  },
  {
    check: 'an app hears when a box goes away and when it wakes',
    toApp: () => (message) =>
      isLive(message, 'boxes') && message.data?.['awake'] === true ? undefined : message,
  },
  {
    check: 'a command for a box that sleeps is taken, and done when it wakes',
    toBox: command('session.open', (order) => ({ ...order, to: network.harbour })),
  },
  {
    check: 'a cancel that comes before a box wakes is in time',
    toBox: command('cancel', (order) => ({ ...order, args: { command: 'another' } })),
  },
  {
    check: 'a command that ran out while a box slept is not done',
    toBox: params('command.send', later),
  },
];

const live: Broken[] = [
  {
    check: 'a changed row of the list goes whole to every app',
    toApp: () => (message) => (isLive(message, 'session') ? undefined : message),
  },
  {
    check: 'the queue is beside the end of a session, in the order it will run',
    toApp: results(({ queue: waiting, ...result }) =>
      Array.isArray(waiting) ? { ...result, queue: waiting.toReversed() } : result,
    ),
  },
  {
    check: 'the order of the queue goes to who has the session open',
    toApp: () => (message) => (isLive(message, 'queue') ? undefined : message),
  },
  {
    check: 'an app that has left a session is not told what is written there',
    toBox: params('session.leave', () => ({ session: `${network.harbour}-guide` })),
  },
];

const details: Broken[] = [
  {
    check: 'a text too long for the log is cut there, and can be fetched whole',
    toApp: results((result) => (result['size'] === undefined ? result : { ...result, size: 1 })),
  },
  {
    check: 'a detail that is not there is not found',
    toBox: params('detail.get', () => ({})),
  },
];

export const brokenVersions: readonly Broken[] = [
  ...line,
  ...lists,
  ...values,
  ...orders,
  ...pages,
  ...turns,
  ...queue,
  ...steers,
  ...sleep,
  ...live,
  ...details,
];
