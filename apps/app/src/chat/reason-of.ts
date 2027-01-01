const reasons: ReadonlyMap<string, string> = new Map([
  ['unsupported', 'its box is too old for this'],
  ['expired', 'its box was away for too long'],
  ['away', 'its box could not be reached'],
  ['no_answer', 'there was no answer in time'],
  ['bad_answer', 'its box gave an answer that makes no sense'],
  ['bad_request', 'its box did not understand it'],
  ['not_found', 'its box does not have it'],
  ['not_allowed', 'it is not allowed'],
  ['not_possible', 'it is not possible any more'],
  ['only_to_know', 'the agent gets it with its next message, and is not to act on it by itself'],
  ['in_turn', 'a turn of it runs'],
  ['messages_wait', 'a message still waits there'],
  ['uncommitted', 'its worktree has changes without a commit'],
  ['pull_request_open', 'a pull request of it is open'],
  ['pull_request_unknown', 'GitHub did not say whether its pull request is still open'],
  ['no_manager', 'the Director or Lead that it is to report to is not there'],
  ['not_a_lead', 'only the Director and its Leads can have others report to them'],
  ['team_full', 'as many are open there as the limit allows'],
  ['opened_enough', 'agents have opened as many sessions there today as they may'],
  ['wrong_agent', 'this kind of agent cannot have that role yet'],
  ['needs_somebody', 'it needs somebody'],
  ['has_builders', 'it still has open Builders'],
  ['operator_named', 'you gave it its name'],
  ['under_way', 'an update of it is under way already'],
  ['not_updated', 'its box goes on with the version it had'],
  ['newer', 'it was changed somewhere else just now'],
  ['interrupted', 'Flux stopped part-way'],
  ['closed', 'the connection was closed'],
  // It may be the app's own, from a line that broke. That one is over in about a minute.
  [
    'already_open',
    'another pairing is open, perhaps your own from a moment ago. Try again in a minute, or end the other one where it was opened',
  ],
  ['too_big', 'it is too long'],
  ['failed', 'its box had a fault'],
  ['disk_full', 'the disk of its box is full'],
  ['too_much', 'its box holds too many files that were not sent yet'],
  ['unread', 'this device cannot read it any more'],
]);

// Why something did not work, in words, for after a colon. Of a code that a later box sends there
// is only to say that it is not known here.
export const reasonOf = (code: string | undefined): string =>
  reasons.get(code ?? '') ?? 'for a reason this app does not know';
