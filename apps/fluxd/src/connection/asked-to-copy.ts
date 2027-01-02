import type { Methods } from '../answers/reading.ts';
import { refusal as no } from '../answers/refusal.ts';
import type { Copier } from '../log/copier.ts';

const unmet = no('unsupported', 'this box copies only with one that has said that it can');

// Answers what another full box asks of the log.
export const askedToCopy =
  ({ have, page }: Pick<Copier, 'have' | 'page'>) =>
  (box: string): Methods => ({
    'log.have': (params) => {
      const mine = have(box, params);
      return mine === null ? unmet : { parts: [mine] };
    },
    'log.page': (params) => {
      const found = page(box, params);
      return found === null ? unmet : { parts: [found] };
    },
  });
