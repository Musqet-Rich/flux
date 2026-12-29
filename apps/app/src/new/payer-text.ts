import type { Payer } from './payer-of.ts';

const words: Readonly<Record<Payer, string>> = {
  api: 'It costs per use.',
  cloud: 'Your cloud provider charges for it.',
  account: 'The account of this box still pays.',
  unknown: 'This app does not know who pays for it.',
};

// Who pays, in a sentence, for something that was found.
export const payerText = (payer: Payer): string => words[payer];
