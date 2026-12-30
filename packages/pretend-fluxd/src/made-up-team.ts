import type { InboxPlace, QueueItem, Report, SessionState, TurnHow, Usage } from '@flux/protocol';

import type { Step } from './made-up-steps.ts';
import { network } from './network.ts';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

export interface MadeUp {
  name: string;
  box: string;
  title: string;
  // `director` stands for whoever is that now (6-director).
  reportsTo?: string;
  repo?: string;
  // Milliseconds since the last thing in it.
  quiet: number;
  // What stands in it before that, a minute each.
  before?: readonly Step[];
  // What was said and answered, a turn each.
  talk: readonly (readonly [string, string])[];
  state: Pick<SessionState, 'run'> & Partial<SessionState>;
  // How the last turn ended, if not well.
  how?: TurnHow;
  // What each turn used, if not the usual.
  usage?: Usage[];
  choices?: string[];
  report?: Pick<Report, 'kind' | 'needs' | 'status'>;
  // Whether its agent has given the person files.
  hasSent?: boolean;
  queued?: { status: QueueItem['status']; text: string };
  // `until` is in milliseconds from now.
  place?: Pick<InboxPlace, 'place' | 'until' | 'by'>;
  // Whether the operator has had the last result on screen.
  isSeen?: boolean;
  isDeleted?: boolean;
}

const idOf = ({ box, name }: Pick<MadeUp, 'box' | 'name'>): string => `${box}-${name}`;
const director = { box: network.harbour, name: 'director' };
const lantern = 'example.invalid/team/lantern';
const fieldnotes = 'example.invalid/team/fieldnotes';

// Long enough for several pages.
const longTalk = Array.from({ length: 90 }, (_, at): readonly [string, string] => [
  `Check page ${String(at + 1)} of the guide.`,
  `Page ${String(at + 1)} is right. Two links pointed to an old address, and I changed them.`,
]);

const first: readonly MadeUp[] = [
  {
    ...director,
    title: 'Director',
    quiet: 4 * minute,
    talk: [
      ['Morning. What is the team on?', 'The export fix is ready. The guide needs new pictures.'],
      ['And tonight?', 'Shall I ship the export fix tonight, or wait and send both together?'],
    ],
    state: { run: 'needs_you', why: 'question' },
    choices: ['Ship it tonight', 'Wait for both'],
  },
  {
    name: 'export',
    box: network.workshop,
    title: 'Export rounding',
    reportsTo: 'director',
    repo: lantern,
    quiet: 18 * minute,
    talk: [['Totals are a cent off.', 'They now round once, at the end. All **212 tests** pass.']],
    state: {
      run: 'finished',
      folder: '/data/worktrees/export-rounding',
      branch: 'export-rounding',
      pullRequests: [
        {
          id: 'example.invalid/team/lantern#41',
          state: 'open',
          head: '4f1c2ab',
          waits: true,
          title: 'Round totals once, at the end',
          checks: 'passed',
          review: 'required',
          trouble: null,
        },
      ],
    },
    report: { kind: 'done', needs: 'manager', status: 'The export fix is ready to ship.' },
  },
  {
    name: 'guide',
    box: network.harbour,
    title: 'Check the guide',
    repo: fieldnotes,
    quiet: 55 * minute,
    talk: longTalk,
    state: { run: 'finished' },
  },
  {
    name: 'asleep',
    box: network.attic,
    title: 'Sort the old photos',
    quiet: 9 * hour,
    talk: [['Sort them by year.', 'Done: 14 folders, one per year.']],
    state: { run: 'finished' },
  },
];

// Of each way to need someone or to wait, one.
const waiting: readonly MadeUp[] = [
  {
    name: 'search',
    box: network.harbour,
    title: 'Speed up the search',
    repo: lantern,
    quiet: minute,
    talk: [['Where does the time go?', 'Most of it goes into reading the same file twice.']],
    state: { run: 'finished', branch: 'faster-search' },
    hasSent: true,
    queued: { status: 'waiting', text: 'Mend that. It may take a long while.' },
  },
  {
    name: 'limit',
    box: network.harbour,
    title: 'Translate the menus',
    quiet: 25 * minute,
    talk: [['Start with Dutch.', 'Dutch is half done.']],
    state: { run: 'waiting_for_account', why: 'no_account' },
    how: 'out',
  },
  {
    name: 'outage',
    box: network.workshop,
    title: 'Tidy the tests',
    quiet: 12 * minute,
    talk: [['Remove the tests that test nothing.', 'I found 9 so far.']],
    state: { run: 'waiting_for_account', why: 'service' },
    how: 'out',
  },
  {
    name: 'failed',
    box: network.workshop,
    title: 'Update the packages',
    repo: fieldnotes,
    quiet: 40 * minute,
    talk: [['Update everything.', 'I started with the smallest ones.']],
    state: { run: 'needs_you', why: 'failed' },
    how: 'failed',
  },
  {
    name: 'cut',
    box: network.harbour,
    title: 'Draw the new icons',
    quiet: 50 * minute,
    talk: [
      ['How many icons are there?', 'Six, and all are old.'],
      ['Draw them anew.', 'Three are done.'],
    ],
    state: { run: 'needs_you', why: 'cut' },
    how: 'cut',
  },
  {
    name: 'worktree',
    box: network.workshop,
    title: 'Try the other database',
    repo: lantern,
    quiet: 2 * hour,
    talk: [['Could we use the other one?', 'We could. I need a copy of the repo to try it in.']],
    state: { run: 'needs_you', why: 'worktree_failed' },
  },
  {
    name: 'held',
    box: network.workshop,
    title: 'Sort the inbox rules',
    quiet: 3 * hour,
    talk: [['List the rules.', 'There are 31, and 4 of them never match.']],
    state: { run: 'needs_you', why: 'held' },
    queued: { status: 'held', text: 'Then remove those four.' },
  },
  {
    name: 'away',
    box: network.workshop,
    title: 'Count the visitors',
    quiet: 26 * hour,
    talk: [['Count them per week.', 'The first two weeks are counted.']],
    state: { run: 'needs_you', why: 'away' },
    how: 'cut',
  },
  {
    name: 'full',
    box: network.harbour,
    title: 'Read the old letters',
    quiet: 5 * hour,
    // One that nobody knows the price of.
    usage: [{ name: 'odd-1', input: 5000, output: 700 }],
    talk: [['Read them all and make a list.', 'I have read 212 letters.']],
    state: { run: 'needs_you', why: 'context_full', context: 198_000, contextCompacted: 167_000 },
  },
  {
    name: 'sign-in',
    box: network.harbour,
    title: 'Set up the mail tests',
    repo: fieldnotes,
    quiet: 30 * minute,
    talk: [['Which tests send mail?', 'Three of them, all to made-up addresses.']],
    state: {
      run: 'needs_you',
      why: 'sign_in',
      foundSignIns: [
        {
          id: 'found-1',
          name: 'ANTHROPIC_API_KEY',
          place: 'fieldnotes/.claude/settings.json',
          from: 'repo',
          carriesSignIn: null,
          address: null,
        },
      ],
    },
    queued: { status: 'held', text: 'Run them.' },
  },
  {
    name: 'other-account',
    box: network.harbour,
    title: 'Clean up the wiki',
    quiet: 6 * hour,
    talk: [['Which pages are old?', 'Eleven pages have not changed in three years.']],
    state: { run: 'needs_you', why: 'other_account' },
  },
  {
    name: 'no-answer',
    box: network.workshop,
    title: 'Check the backups',
    quiet: 7 * hour,
    talk: [['Did last night go well?', 'Yes, all four are there.']],
    state: { run: 'needs_you', why: 'no_answer' },
  },
  {
    name: 'no-service',
    box: network.workshop,
    title: 'Name the colours',
    quiet: 4 * hour,
    talk: [['Give each colour a name.', 'Eight have one now.']],
    state: { run: 'needs_you', why: 'service' },
    how: 'out',
  },
];

// In the other places of the inbox, or with something left running.
const elsewhere: readonly MadeUp[] = [
  {
    name: 'preview',
    box: network.harbour,
    title: 'Preview of the new site',
    repo: fieldnotes,
    quiet: 35 * minute,
    talk: [['Show me the new site.', 'It runs at port 4000. I leave it on.']],
    state: {
      run: 'finished',
      background: [
        { id: 'server', title: 'npm run preview', sort: 'command' },
        { id: 'pictures', title: 'Look for pictures that are too large', sort: 'agent' },
      ],
    },
    isSeen: true,
  },
  {
    name: 'moving',
    box: network.workshop,
    title: 'Rename the project',
    quiet: minute,
    talk: [['Which name is still free?', 'Lantern is, everywhere we need it.']],
    state: { run: 'finished', doing: 'move' },
  },
  {
    name: 'snoozed',
    box: network.harbour,
    title: 'Plan the summer release',
    quiet: day,
    talk: [['What is left for summer?', 'Five things. None of them is urgent.']],
    state: { run: 'finished' },
    place: { place: 'snoozed', until: 3 * day },
    isSeen: true,
  },
  {
    name: 'settled',
    box: network.harbour,
    title: 'Mend the login page',
    repo: lantern,
    quiet: 2 * day,
    talk: [['The button does nothing.', 'It does now. The change is merged.']],
    state: {
      run: 'finished',
      folder: '/data/worktrees/login-button',
      branch: 'login-button',
      pullRequests: [
        {
          id: 'example.invalid/team/lantern#38',
          state: 'merged',
          head: '91d0e7c',
          waits: false,
          title: 'The login button works again',
          checks: 'passed',
          review: 'approved',
          trouble: null,
        },
      ],
    },
    place: { place: 'settled' },
    isSeen: true,
  },
  {
    // Nobody settled it: it has been quiet for so long.
    name: 'quiet',
    box: network.workshop,
    title: 'Compare two printers',
    quiet: 5 * day,
    talk: [['Which one is cheaper to run?', 'The second, by about a third.']],
    state: { run: 'finished' },
    isSeen: true,
  },
  {
    name: 'deleted',
    box: network.harbour,
    title: 'A quick try',
    quiet: 3 * day,
    talk: [['Say hello.', 'Hello.']],
    state: { run: 'finished' },
    isDeleted: true,
  },
];

export const madeUpTeam: { director: string; idOf: typeof idOf; sessions: readonly MadeUp[] } = {
  director: idOf(director),
  idOf,
  sessions: [...first, ...waiting, ...elsewhere],
};
