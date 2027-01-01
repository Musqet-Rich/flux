// The same as in broken-versions.ts, for turns, the queue and what comes live. Not a test itself.
import { network } from '../src/network.ts';
import type { Broken, Fields } from './spoil.ts';
import { spoil } from './spoil.ts';

const { params, results, rows, texts, isLive, command, later } = spoil;

const isText = (text: string): boolean => text.includes('"kind":"queue"');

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
  {
    check: 'a session has cost what its turns say, and a price that is not known is said',
    toApp: results((result) =>
      result['dollars'] === undefined ? result : { ...result, dollars: 0 },
    ),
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
    // It believes the app.
    check: 'a message that answers another has its words, as the box has them',
    toApp: texts(/"from":"operator","text":"One"/u, '"from":"agent","text":"Made up"'),
  },
  {
    check: 'stop ends the turn it names and no other, and holds the queue',
    toBox: command('session.stop', (order) => ({
      ...order,
      name: 'session.model',
      args: {},
    })),
  },
  {
    // A box that does not know the difference.
    check: 'what is only to be known starts nothing, and goes in front of the next message',
    toBox: command('session.send', (order) => ({
      ...order,
      args: { ...order.args, onlyToKnow: undefined },
    })),
  },
  {
    check: 'what is only to be known is shown, edited and removed, and never sent now',
    toBox: command('queue.now', (order) => ({ ...order, name: 'queue.remove' })),
  },
  {
    // A box that does not know that it is to clear anything.
    check:
      'an order that clears the context first is refused in a turn, and else is all that the agent knows',
    toBox: command('session.send', (order) => ({
      ...order,
      args: { ...order.args, fresh: undefined },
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

const compacting: Broken[] = [
  {
    check: '"Compact now" waits for the turn, and can be taken back until then',
    toBox: command('session.compact', (order) =>
      order.args?.['wanted'] === false ? { ...order, name: 'session.model', args: {} } : order,
    ),
  },
  {
    check: '"Compact now" waits for the turn, and can be taken back until then',
    toBox: command('session.compact', (order) => ({
      ...order,
      args: { wanted: order.args?.['wanted'] },
    })),
  },
  {
    check: '"Compact now" is over with a word of what came of it',
    toBox: command('session.compact', (order) => ({ ...order, name: 'session.model', args: {} })),
  },
  {
    check: '"Clear the context" is refused in a turn, and marks its place in the chat',
    toBox: command('session.clear', (order) => ({ ...order, name: 'session.model', args: {} })),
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
    check: 'the queue is beside the end of a session, in the order it will run',
    toApp: rows((row) => ({ ...row, queued: 0 })),
  },
  {
    check: 'the order of the queue goes to who has the session open',
    toApp: () => (message) => (isLive(message, 'queue') ? undefined : message),
  },
  {
    // Each text of the queue comes one frame of entries too late.
    check: 'the order of the queue goes to who has the session open',
    toApp: () => {
      let held: string[] = [];
      return (message) => {
        const all = message.data?.entries;
        if (all === undefined) return message;
        const now = [...held, ...all.filter((text) => !isText(text))];
        held = all.filter((text) => isText(text));
        return { ...message, data: { ...message.data, entries: now } };
      };
    },
  },
  {
    check: 'a page of what is older does not open the session',
    toBox: params('session.page', (rest) => ({ ...rest, before: undefined })),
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
    check: 'the tools of a turn can be fetched later, and what went in and came out of each',
    toBox: params('detail.get', (asked) => ({ ...asked, sort: 'pack' })),
  },
  {
    check: 'the tools of a turn can be fetched later, and what went in and came out of each',
    toApp: texts(/"tools":\d+/u, '"tools":1000'),
  },
  {
    check: 'a detail that is not there is not found',
    toBox: params('detail.get', () => ({})),
  },
];

const files: Broken[] = [
  {
    // It forgets what it had when the line broke.
    check: 'a file is sent in parts, also after a break, and can be fetched once it is whole',
    toApp: (at) =>
      results((result) => (at === 1 && 'has' in result ? { ...result, has: 0 } : result))(),
  },
  {
    check: 'a message waits until its files are here, and what came after it waits too',
    toBox: command('session.send', (order) => ({
      ...order,
      args: { mode: 'queue', message: { text: 'With a file' } },
    })),
  },
  {
    check: 'a message with more files than it can have is refused, also as an edit',
    toBox: command('queue.edit', (order) => ({
      ...order,
      args: { message: order.args?.['message'], edited: { text: 'Without its files' } },
    })),
  },
];

const changes: Broken[] = [
  {
    check: 'the files that a session has changed are listed, and the lines of each',
    toApp: results((result) => ('pieces' in result ? { ...result, pieces: [] } : result)),
  },
  {
    check: 'only a changed file of a session in a repo can be read',
    toApp: () => (message) =>
      message.error?.['code'] === 'no_repo'
        ? { ...message, error: { code: 'failed', text: '' } }
        : message,
  },
  {
    check: 'what is in the folder of a session is listed, and each file can be read',
    toApp: results((result) => ('version' in result ? { ...result, data: '' } : result)),
  },
  {
    check: 'nothing outside the folder of a session can be asked for',
    toApp: () => (message) =>
      message.error?.['code'] === 'not_found'
        ? { ...message, error: { code: 'failed', text: '' } }
        : message,
  },
  {
    // It says that something went wrong, and so that there is something.
    check: 'nothing outside the shared folder of a box can be asked for',
    toApp: () => (message) =>
      message.error?.['code'] === 'not_found'
        ? { ...message, error: { code: 'failed', text: '' } }
        : message,
  },
  {
    // The oldest first.
    check: 'what the agent gives the person comes at once, is listed, and can be fetched',
    toApp: results((result) =>
      Array.isArray(result['files'])
        ? { ...result, files: result['files'].toReversed() as unknown[] }
        : result,
    ),
  },
];

const search: Broken[] = [
  {
    check: 'a message is found by its words, and leads to its place',
    toApp: results((result) =>
      Array.isArray(result['hits'])
        ? { ...result, hits: result['hits'].map((hit: object) => ({ ...hit, found: [] })) }
        : result,
    ),
  },
  {
    check: 'a message given twice is found once, where it was given last',
    toApp: results((result) =>
      Array.isArray(result['hits'])
        ? { ...result, hits: result['hits'].flatMap((hit: object) => [hit, hit]) }
        : result,
    ),
  },
  {
    check: 'a message given twice is found once, where it was given last',
    toApp: results((result) => ('hits' in result ? { ...result, hits: [] } : result)),
  },
  {
    // It leads to another place of the same log.
    check: 'a message given twice is found once, where it was given last',
    toApp: results((result) =>
      Array.isArray(result['hits'])
        ? {
            ...result,
            hits: result['hits'].map((hit: Fields) => ({
              ...hit,
              place: { ...hit.place, seq: 1 },
            })),
          }
        : result,
    ),
  },
  {
    check: 'a title is found, and nothing of a session that was deleted',
    toApp: results((result) => ('hits' in result ? { ...result, hits: [] } : result)),
  },
];

export const brokenTurns: readonly Broken[] = [
  ...search,
  ...turns,
  ...queue,
  ...steers,
  ...compacting,
  ...sleep,
  ...live,
  ...details,
  ...files,
  ...changes,
];
