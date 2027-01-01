import type { Token, Tokens } from 'marked';

import type { MathsFound } from '../maths/maths-found.ts';

// A formula among the pieces that `marked` makes.
export interface MathsToken extends Tokens.Generic, MathsFound {
  type: 'maths';
  raw: string;
}

export const isMathsToken = (token: Token): token is MathsToken => token.type === 'maths';
