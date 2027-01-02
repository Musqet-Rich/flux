import type { BoxPresence, OfferedAgent, Usage } from '@flux/protocol';
import { accountAsks, attachmentLimits, folderFiles, terminalAsks } from '@flux/protocol';

import type { Draft } from './pretend-log.ts';

// The made-up boxes. An id is 22 characters.
const idOf = (name: string): string => name.padEnd(22, '_');

const harbour = idOf('harbour');
const workshop = idOf('workshop');
const attic = idOf('attic-laptop');
// The app that is connected, as its member id.
const app = idOf('pretend-app');

// What it can do beyond 3.0 (2-messages-versions, 2.6).
const features = [
  attachmentLimits.name,
  'only-to-know',
  'fresh',
  'reply',
  'changes',
  'worktree',
  'open-director',
  'rename',
  'files',
  folderFiles.shared,
  terminalAsks.name,
  accountAsks.name,
];

const hour = 3_600_000;

const account = 'made-up-org personal@example.invalid subscription';
// What a turn uses.
const usage: Usage[] = [{ name: 'large-1', input: 900, output: 400, cost: 0.0125 }];

const spare = 'made-up-org spare@example.invalid api';

const efforts = ['low', 'medium', 'high'];
const agents: OfferedAgent[] = [
  {
    id: 'claude',
    version: '1.0.0',
    tested: { oldest: '0.9.0', newest: '1.0.0', is: 'tested' },
    own: 'default',
    models: [
      { id: 'default', name: 'Default', about: 'Large, for most work', runs: 'large-1', efforts },
      { id: 'large', name: 'Large', about: 'For most work', runs: 'large-1', efforts },
      { id: 'middle', name: 'Middle', about: null, runs: 'middle-1', efforts: ['low', 'high'] },
      { id: 'small', name: 'Small', about: 'Quick answers', runs: 'small-1', efforts: [] },
    ],
  },
];

// Everything in force that is not about a session.
const values = (now: number): Draft[] => [
  ...[
    { box: harbour, name: 'Harbour' },
    { box: workshop, name: 'Workshop' },
    { box: attic, name: 'Attic laptop' },
  ].map(({ box, name }): Draft => {
    const body = { name, version: '3.0.0', features, addresses: null, relays: null, agents };
    return { kind: 'box.info', box, body };
  }),
  { kind: 'account', body: { id: account, name: 'Personal', type: 'subscription', limit: null } },
  { kind: 'account', body: { id: spare, name: 'Spare API', type: 'api', limit: 50 } },
  ...[harbour, workshop, attic].flatMap((box): Draft[] => [
    {
      kind: 'account.state',
      box,
      body: {
        account,
        signedIn: true,
        signInEnds: now + 200 * 24 * hour,
        fiveHour: 62,
        weekly: 41,
        fiveHourResets: now + 2 * hour,
        weeklyResets: now + 3 * 24 * hour,
        usageReadAt: now,
        outUntil: null,
        readAt: now,
      },
    },
    { kind: 'account.using', box, body: { account } },
    { kind: 'setting', body: { name: `box/${box}/current`, value: account } },
  ]),
];

const boxes = (now: number): BoxPresence[] => [
  { box: harbour, awake: true, last: now },
  { box: workshop, awake: true, last: now },
  { box: attic, awake: false, last: now - 9 * hour },
];

export const network: {
  harbour: string;
  workshop: string;
  attic: string;
  app: string;
  account: string;
  spare: string;
  features: string[];
  usage: Usage[];
  values: typeof values;
  boxes: typeof boxes;
  isBox: (id: string) => boolean;
} = {
  harbour,
  workshop,
  attic,
  app,
  account,
  spare,
  features,
  usage,
  values,
  boxes,
  isBox: (id) => [harbour, workshop, attic].includes(id),
};
