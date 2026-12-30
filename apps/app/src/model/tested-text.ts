import type { OfferedAgent } from '@flux/protocol';

import { modelText } from './model-text.ts';

export interface TestedText {
  // Missing if its box does not say.
  mark: 'Tested' | 'Untested' | 'Cannot be used' | undefined;
  about: string;
}

// By its version, if it says which.
const nameOf = ({ id, version }: OfferedAgent): string =>
  [modelText.agentName(id), version].filter(Boolean).join(' ');

const range = (oldest: string, newest: string): string =>
  oldest === newest ? oldest : `${oldest} to ${newest}`;

// How an agent stands to what the Flux on its box was tested with. One that was
// not tested is never kept from working.
const standing = ({ tested, trouble }: OfferedAgent): TestedText => {
  if (typeof trouble === 'string') {
    return { mark: 'Cannot be used', about: modelText.troubleText(trouble) };
  }
  if (!tested)
    return { mark: undefined, about: 'Its box does not say if it was tested with Flux.' };
  const { oldest, newest, is } = tested;
  const versions = range(oldest, newest);
  if (is === 'tested') return { mark: 'Tested', about: `Flux was tested with ${versions}.` };
  const how = is === 'newer' || is === 'older' ? `It is ${is} than` : 'It is not among';
  return {
    mark: 'Untested',
    about: `${how} the versions Flux was tested with: ${versions}. It runs all the same. If something goes wrong, that may be why.`,
  };
};

export const testedText = { nameOf, standing };
