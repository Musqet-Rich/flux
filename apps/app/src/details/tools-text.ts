import { toolDetails } from '@flux/protocol';

const number = new Intl.NumberFormat('en-GB');

// Why not all tools of a turn are in the list. `count`: how many it used.
const lacking = (listed: number, count: number): string | undefined => {
  if (listed >= count) return undefined;
  const [some, all] = [number.format(listed), number.format(count)];
  return listed === toolDetails.most
    ? `The first ${some} of ${all} tools are listed. A box keeps no more of one turn.`
    : `${some} of ${all} tools ${listed === 1 ? 'is' : 'are'} listed. Its box has nothing of the others.`;
};

// What a box does not have may have been deleted after its time, or was never kept, as while the disk was
// full. It does not say which.
const gone = {
  turn: 'The details of this turn are no longer kept, or never were.',
  tool: 'The details of this tool are no longer kept, or never were.',
};

const headings = { given: 'Given', gave: 'Gave back' };

export const toolsText: {
  lacking: typeof lacking;
  readonly gone: typeof gone;
  readonly headings: typeof headings;
} = { lacking, gone, headings };
