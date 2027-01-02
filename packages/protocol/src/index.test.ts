import { expect, test } from 'vitest';

import type { CommandAnswers, CommandName, Method, Topic } from './index.ts';
import golden from './golden/bad-fields.json' with { type: 'json' };

import * as protocol from './index.ts';

const publicNames = [
  'SecureError',
  'accountAsks',
  'attachmentLimits',
  'branchName',
  'buildStamp',
  'carryOver',
  'changedFiles',
  'channelMessage',
  'commands',
  'entry',
  'entryKinds',
  'features',
  'fluxItem',
  'folderFiles',
  'guestFrame',
  'handshake',
  'handshakeHello',
  'handshakeVersion',
  'hostProof',
  'ids',
  'isAgentCommand',
  'isBlank',
  'keyPair',
  'limits',
  'memberId',
  'memberRecord',
  'needsOperator',
  'offeredAgent',
  'openPairing',
  'pairingLink',
  'protocolVersion',
  'pushNotice',
  'queueOrder',
  'rcFormat',
  'readJson',
  'relayMessage',
  'reply',
  'repoName',
  'requests',
  'roomPath',
  'searchPiece',
  'searchText',
  'settings',
  'signIn',
  'signInAsks',
  'stamps',
  'teamRole',
  'terminalAsks',
  'titleOf',
  'toolDetails',
  'topics',
];

test('exports exactly the public names', () => {
  expect(Object.keys(protocol).toSorted()).toEqual(publicNames);
});

const log = 'boxA-boxA_boxA-boxA_01.run1';
const session = 'boxA-boxA_boxA-boxA_01-s1';
const { entry, entryKinds, commands, requests, topics, channelMessage } = protocol;

// Whether an entry is understood, in all four cases of naming a session and a term or not.
const cases = [{}, { session }, { term: 1 }, { session, term: 1 }];
const casesUnderstood = (kind: string, body: unknown): number[] =>
  cases.flatMap((head, at) => {
    const text = JSON.stringify({ log, seq: 1, stamp: 1, time: 1, kind, ...head, body });
    const read = entry.read(text);
    const good = read.ok && read.value.type === 'entry' && entryKinds.understands(read.value);
    return good ? [at] : [];
  });

const readers: Record<string, (of: string, value: unknown) => boolean> = {
  entry: (of, value) => casesUnderstood(of, value).length === 1,
  command: (of, value) => commands.understands(of as CommandName, value),
  answer: (of, value) => commands.isAnswer(of as keyof CommandAnswers, value),
  params: (of, value) => requests.isParams(of as Method, value),
  result: (of, value) => requests.isResult(of as Method, value),
  topic: (of, value) => topics.understands(of as Topic, value),
  frame: (_of, value) => {
    const read = channelMessage(JSON.stringify(value));
    return read.ok && read.value.type !== 'unknown';
  },
};
const isGood = (reader: string, of: string, value: unknown): boolean =>
  readers[reader]?.(of, value) ?? false;

const put = (value: unknown, [first = '', ...rest]: string[], bad: unknown): unknown => {
  const old = value as Record<string, unknown>;
  const inside = rest.length === 0 ? bad : put(old[first], rest, bad);
  return Array.isArray(value)
    ? value.map((one: unknown, at) => (`${at}` === first ? inside : one))
    : { ...old, [first]: inside };
};
const accepted = ({ reader, of, good, bad }: (typeof golden.examples)[number]): string[] =>
  Object.entries(bad).flatMap(([path, values]) =>
    (values as unknown[])
      .filter((value) => isGood(reader, of, put(good, path.split('.'), value)))
      .map((value) => `${path}: ${JSON.stringify(value)}`),
  );

test.each(golden.examples)('refuses what breaks a field: $reader $of', (example) => {
  expect(isGood(example.reader, example.of, example.good)).toBe(true);
  expect(accepted(example)).toEqual([]);
});

const named = (reader: string): string[] => [
  ...new Set(golden.examples.filter((one) => one.reader === reader).map(({ of }) => of)),
];

test('there are such examples of every kind, topic and method, and every command that takes something', () => {
  const none = ['session.clear', 'session.continue'];
  const ofTerminal = ['terminal.run', 'terminal.stop'];
  const ofPairing = ['pairing.answer', 'pairing.cancel'];
  const ofSignIn = ['signin.cancel'];
  const anyRecord = [
    'account.look',
    'command.send',
    'session.leave',
    'push.target',
    'give',
    ...ofPairing,
    ...ofSignIn,
    ...ofTerminal,
  ];
  expect(named('entry').toSorted()).toEqual(entryKinds.all.toSorted());
  expect(named('topic').toSorted()).toEqual(topics.all.toSorted());
  expect([...named('command'), ...none].toSorted()).toEqual(commands.all.toSorted());
  expect(
    [
      ...named('params'),
      'account.look',
      'box.left',
      'box.repos',
      'push.key',
      'sessions.list',
      'signin.begin',
      'signin.now',
      'values.list',
    ].toSorted(),
  ).toEqual(requests.all.toSorted());
  expect([...named('result'), ...anyRecord].toSorted()).toEqual(requests.all.toSorted());
});
