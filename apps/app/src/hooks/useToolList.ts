import type { ToolDetail } from '@flux/protocol';
import { toolDetails } from '@flux/protocol';
import { useCallback } from 'react';

import { AskError } from '../connection/ask-error.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { Reading } from './useReading.ts';
import { useReading } from './useReading.ts';
import { useWhileShown } from './useWhileShown.ts';

// The tools that a turn used, from the box that ran it. Gone once that is closed.
export const useToolList = (
  { connection }: Pick<AppParts, 'connection'>,
  box: string,
  turn: string,
): Reading<readonly ToolDetail[]> => {
  const whileShown = useWhileShown();
  const ask = useCallback(async () => {
    const bytes = await connection.detail({ sort: 'tools', id: turn }, box, whileShown());
    const reading = toolDetails.read(new TextDecoder().decode(bytes));
    if (!reading.ok) throw AskError.own('bad_answer', 'the list of tools made no sense');
    return reading.value;
  }, [connection, box, turn, whileShown]);
  return useReading(ask, { when: '', isHeld: false });
};
