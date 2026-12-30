import type { MadeUp } from './made-up-team.ts';
import { madeUpTeamChat } from './made-up-team-chat.ts';
import { network } from './network.ts';

const minute = 60_000;
const lantern = 'example.invalid/team/lantern';
const fieldnotes = 'example.invalid/team/fieldnotes';

const exporting = `${network.workshop}-export`;
const docs = `${network.harbour}-docs`;

// A second Lead, and those that report to the two: done, settled, on a box that is asleep, and one
// that waits for the operator. The chat of that Lead has one of each thing that a team brings.
export const madeUpBuilders: readonly MadeUp[] = [
  {
    name: 'docs',
    box: network.harbour,
    title: 'Docs refresh',
    reportsTo: 'director',
    repo: fieldnotes,
    quiet: 6 * minute,
    before: madeUpTeamChat.lead,
    talk: [['Bring the guide up to date.', 'The pages are rewritten. The pictures are next.']],
    state: { run: 'finished', branch: 'docs-refresh' },
    report: {
      kind: 'progress',
      needs: 'none',
      status: 'The pages are done, the pictures are not.',
    },
  },
  {
    name: 'dates',
    box: network.workshop,
    title: 'Tests for the date filter',
    reportsTo: exporting,
    repo: lantern,
    quiet: 9 * minute,
    talk: [['Test the filter at the end of a month.', 'Seven tests, and all pass.']],
    state: { run: 'finished', branch: 'date-tests' },
    report: { kind: 'done', needs: 'manager', status: 'Seven tests for the filter, all pass.' },
  },
  {
    name: 'rounding',
    box: network.workshop,
    title: 'Find where it rounds',
    reportsTo: exporting,
    repo: lantern,
    quiet: 5 * 60 * minute,
    talk: [['Where are totals rounded?', 'In three places. One is enough.']],
    state: { run: 'finished' },
    report: { kind: 'done', needs: 'manager', status: 'It rounds in three places.' },
    place: { place: 'settled', by: exporting },
    isSeen: true,
  },
  {
    name: 'pictures',
    box: network.harbour,
    title: 'Take new pictures',
    reportsTo: docs,
    repo: fieldnotes,
    quiet: 7 * minute,
    before: madeUpTeamChat.pictures,
    talk: [['Take each picture again.', 'Eleven are done. Shall the dark ones be taken as well?']],
    state: { run: 'needs_you', why: 'question' },
    choices: ['Take both', 'Only the light ones'],
    report: { kind: 'question', needs: 'operator', status: 'Shall I take the dark ones as well?' },
  },
  {
    name: 'links',
    box: network.attic,
    title: 'Look for dead links',
    reportsTo: docs,
    repo: fieldnotes,
    quiet: 8 * minute,
    before: madeUpTeamChat.links,
    talk: [['Try every link in the guide.', 'Two of 140 are dead.']],
    state: { run: 'finished' },
    report: { kind: 'done', needs: 'manager', status: 'Two links are dead.' },
  },
];
