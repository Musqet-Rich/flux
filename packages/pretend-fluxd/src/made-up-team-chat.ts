import type { Step } from './made-up-steps.ts';
import { madeUpSteps } from './made-up-steps.ts';
import { network } from './network.ts';

const { given, said, reported, ended } = madeUpSteps;

const docs = `${network.harbour}-docs`;
const fromDirector = `session:${network.harbour}-director`;
const fromLead = `session:${docs}`;
const byApp = `app:${network.app}`;

const asked = (id: string, name: string, by: string, args: object): Step[] => [
  { kind: 'command', body: { id, to: docs, name, args, by, term: null, until: 0 } },
  { kind: 'command.result', body: { id, state: 'done' } },
];

// What those that report to it had to say before they were done, in chats of their own.
const pictures: readonly Step[] = [
  ...given('pictures-order', 'pictures-turn-a', 'Take each picture again, in the new colours.', {
    from: fromLead,
  }),
  said('pictures-turn-a', 'Four are done.'),
  reported({
    id: 'pictures-half',
    turn: 'pictures-turn-a',
    kind: 'progress',
    needs: 'none',
    status: 'Four are done.',
    next: 'The other seven.',
  }),
  ended('pictures-turn-a', ['pictures-order']),
  reported({
    id: 'pictures-asks',
    kind: 'question',
    needs: 'operator',
    status: 'Two pictures show **real names**. May I leave them out?',
  }),
];

const links: readonly Step[] = [
  ...given('links-order', 'links-turn-a', 'Try every link in the guide.', { from: fromLead }),
  said('links-turn-a', 'I am at it.'),
  reported({
    id: 'links-half',
    turn: 'links-turn-a',
    kind: 'progress',
    needs: 'none',
    status: 'Half of the links are tried, and none is dead so far.',
  }),
  ended('links-turn-a', ['links-order']),
  reported({
    id: 'links-blocked',
    kind: 'blocked',
    needs: 'manager',
    status:
      'The list of pages is in no file that I can find.\n\n- not in `docs/`\n- not in `site/`',
    next: 'Tell me where it is, and I go on.',
  }),
  reported({
    id: 'links-rest',
    kind: 'progress',
    needs: 'none',
    code: 'service',
    status: 'The service cannot be reached, so its work stopped.',
    next: 'It tries again by itself every few minutes, and goes on when that works.',
  }),
];

// The chat of a Lead with one of each thing that can stand in it.
const lead: readonly Step[] = [
  ...given(
    'docs-order',
    'docs-turn-a',
    'Bring the guide **up to date**:\n\n- one session takes the pictures\n- one tries the links',
    { from: fromDirector },
  ),
  said('docs-turn-a', 'Two sessions are at it: one for the pictures, and one for the links.'),
  reported({
    id: 'docs-first',
    turn: 'docs-turn-a',
    kind: 'progress',
    needs: 'none',
    status: 'Two sessions are at it: one for the pictures, and one for the links.',
    next: 'I wait for the two.',
  }),
  ended('docs-turn-a', ['docs-order']),
  ...given('docs-known', 'docs-turn-b', 'The site gets a new address on Monday.', {
    from: fromDirector,
    onlyToKnow: true,
  }),
  ...given(
    'docs-wake',
    'docs-turn-b',
    '4 reports. Two pictures show real names. The list of pages is in no file.',
    {
      from: 'flux',
      what: 'wake',
      reports: ['pictures-asks', 'links-blocked', 'pictures-half', 'links-half'].map((id) => ({
        id,
      })),
    },
  ),
  said('docs-turn-b', 'The list is in `guide/pages.txt`, and I have said so.'),
  reported({
    id: 'docs-by-flux',
    turn: 'docs-turn-b',
    kind: 'stopped',
    needs: 'none',
    code: 'no_report',
    status: 'The list is in `guide/pages.txt`, and I have said so.',
  }),
  ended('docs-turn-b', ['docs-known', 'docs-wake']),
  ...given('docs-pull', 'docs-turn-c', 'All checks of the pull request fieldnotes#12 passed.', {
    from: 'flux',
    what: 'pull_request',
  }),
  ...asked('docs-stop', 'session.stop', fromDirector, { turn: 'docs-turn-c' }),
  ended('docs-turn-c', ['docs-pull'], 'stopped'),
  ...asked('docs-go-on', 'session.continue', byApp, {}),
  ...given('docs-carry-on', 'docs-turn-d', 'Look how far you came, and then go on.', {
    from: 'flux',
    what: 'carry_on',
  }),
  said('docs-turn-d', 'The pull request was merged already. Nothing was left to do.'),
  ended('docs-turn-d', ['docs-carry-on']),
  ...given('docs-rest', 'docs-turn-e', 'Look for dead links: at rest, nothing asked.', {
    from: 'flux',
    what: 'wake',
    reports: [{ id: 'links-rest' }],
  }),
  said('docs-turn-e', 'It goes on by itself, so I leave it.'),
  ended('docs-turn-e', ['docs-rest']),
];

export const madeUpTeamChat: Record<'lead' | 'pictures' | 'links', readonly Step[]> = {
  lead,
  pictures,
  links,
};
