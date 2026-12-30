import type { OfferedAgent } from '@flux/protocol';

import { modelText } from '../model/model-text.ts';
import type { Attached } from './attached-files.ts';
import { mayBePicture } from './may-be-picture.ts';

// Said before pictures are sent to an agent that is not shown any. Nothing if its box does not say.
export const notShownText = (
  agent: Pick<OfferedAgent, 'id' | 'pictures'> | undefined,
  files: readonly Pick<Attached, 'name' | 'blob'>[],
): string | undefined =>
  agent?.pictures === false &&
  files.some(({ name, blob }) => mayBePicture({ name, mime: blob?.type }))
    ? `${modelText.agentName(agent.id)} is not shown pictures. It gets them as files.`
    : undefined;
