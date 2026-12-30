import type { SessionRow } from '@flux/protocol';

import { isOperatorsToLook } from '../team/is-operators-to-look.ts';
import { stateWords } from '../team/state-words.ts';
import type { ToolPlace } from './flux-tool.ts';
import { isForOperator } from './is-for-operator.ts';

// Why a session that needs somebody or something is not closed by its manager, and what to do instead.
export const needWords = ({ store }: ToolPlace, row: SessionRow): string => {
  if (row.state?.why === 'question') {
    return 'It asks something. Answer it with flux_send, and close it once it has gone on with that.';
  }
  if (row.state?.run === 'waiting_for_account') {
    return row.state.why === 'service'
      ? 'The service could not be reached for it, and it goes on by itself once that works again. Leave it open until then.'
      : 'It waits for an account, and goes on by itself once it has one. Leave it open until then, or tell the operator if that takes too long.';
  }
  if (isOperatorsToLook(store, row)) {
    return 'It failed several times in a row, and the operator was asked to look there. Leave it to the operator, unless they tell you what to do.';
  }
  const why = `It ${stateWords(row)}.`;
  return isForOperator(row)
    ? `${why} Only the operator can put that right, so tell the operator.`
    : `${why} Give it an order with flux_send that settles that, or ask the operator to settle the session.`;
};
