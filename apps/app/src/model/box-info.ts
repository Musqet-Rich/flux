import type { BoxInfo } from '@flux/protocol';

import type { Value } from '../connection/value-list.ts';

// What a box says of itself, if it has said it.
export const boxInfo = (values: readonly Value[], box: string): BoxInfo | undefined => {
  const info = values.find((one) => one.kind === 'box.info' && one.box === box);
  return info?.kind === 'box.info' ? info.body : undefined;
};
