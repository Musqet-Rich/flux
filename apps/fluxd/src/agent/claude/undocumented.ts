import { list } from './list.ts';
import { record } from './record.ts';

// Every part of Claude's own protocol that Flux depends on and Anthropic does not document is
// named here and nowhere else. Each was seen to work on the versions Flux is tested with, and may
// change in any release: the contract tests are what notices.

export const undocumented = {
  // Makes Claude ask its permission questions on the same stream, as `control_request`.
  askOnStream: ['--permission-prompt-tool', 'stdio'],

  // Which messages a row of a history shows as read. Messages that waited together open one turn
  // and leave one row: the last one's id is the row's, the others are in `mergedSendUuids`. A
  // message read in the middle of a turn is an attachment. A `queue-operation` row also names
  // messages, but only as handed over, which is not read.
  readIn: (row: unknown): readonly string[] => {
    const { type, uuid, mergedSendUuids, attachment } = record(row);
    const { type: kind, source_uuid: source } = record(attachment);
    const found = [
      ...(type === 'user' ? [uuid, ...list(mergedSendUuids)] : []),
      ...(kind === 'queued_command' ? [source] : []),
    ];
    return found.filter((id) => typeof id === 'string');
  },
};
