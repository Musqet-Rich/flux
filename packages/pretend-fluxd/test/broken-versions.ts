// Boxes that each break one promise, by spoiling what crosses the line. Not a test itself.
import { network } from '../src/network.ts';
import { brokenTeams } from './broken-teams.ts';
import { brokenTerminals } from './broken-terminals.ts';
import { brokenTurns } from './broken-turns.ts';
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
    check: 'the line of a session that asks has its question, until it is answered',
    toApp: rows((row) => ({ ...row, asks: 'Is this the one?' })),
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
  {
    check: 'the values say what each box is, and which are awake',
    toApp: results((result) =>
      result.boxes === undefined
        ? result
        : { ...result, boxes: result.boxes.map(({ box, awake }) => ({ box, awake })) },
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
    check: 'a title from an app is one line, and the operator’s',
    toApp: texts(/"by":null/u, '"by":"somebody"'),
  },
  {
    check: 'a title from an app is one line, and the operator’s',
    toApp: rows((row) => ({
      ...row,
      active: row['title'] === 'Mend the gate' ? 1 : row['active'],
    })),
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
    check: 'a message to a session that is deleted is refused, and the agent never gets it',
    toBox: command('session.send', (order) => ({ ...order, to: `${network.harbour}-guide` })),
  },
  {
    check: 'a cancel that comes too late says so and changes nothing',
    toApp: texts(/"inTime":false/u, '"inTime":true'),
  },
];

const repos: Broken[] = [
  {
    check: 'a box says which repos it has, each by a name that holds no address',
    toApp: results((result) =>
      result['repos'] === undefined
        ? result
        : { repos: [{ repo: { remote: 'https://example.invalid/a' }, folder: '/a' }] },
    ),
  },
  {
    check: 'a repo that is named by its address is refused, and nothing of it is written',
    toApp: () => (message) =>
      message.error
        ? { ...message, error: { ...message.error, text: 'a-made-up-token' } }
        : message,
  },
];

const pages: Broken[] = [
  {
    check: 'the pages of a session, newest first, leave nothing out',
    toApp: results((result) =>
      result['older'] === true
        ? { ...result, entries: withoutOneMessage(result.entries ?? []) }
        : result,
    ),
  },
  {
    check: 'a page goes back to an old message that an app is after',
    toBox: params('session.page', ({ until: _until, ...rest }) => rest),
  },
  {
    check: 'after a break an app gets exactly what it has missed',
    toBox: params('session.page', (rest) => ({ ...rest, newer: false })),
  },
  {
    check: 'a box that holds less than an app has seen says that it is behind',
    toBox: params('session.page', (rest) => ({ ...rest, seen: {} })),
  },
  {
    check: 'who stopped a session and had it go on comes with its page, as it came live',
    toApp: results((result) => ({ ...result, beside: undefined })),
  },
  {
    check: 'a page of a session that is not there is not found',
    toBox: params('session.page', (rest) => ({ ...rest, session: `${network.harbour}-guide` })),
  },
];

const withoutOneMessage = (page: readonly string[]): string[] =>
  page.toSpliced(
    page.findIndex((text) => text.includes('"kind":"msg.')),
    1,
  );

export const brokenVersions: readonly Broken[] = [
  ...line,
  ...lists,
  ...values,
  ...orders,
  ...brokenTeams,
  ...repos,
  ...pages,
  ...brokenTurns,
  ...brokenTerminals,
];
