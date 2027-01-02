import { askYes } from '../terminal/ask-yes.ts';
import { drainInput } from '../terminal/drain-input.ts';
import { askHere, type PersonHere } from './ask-here.ts';

// The one question before what cannot be undone. Only what is typed once it can be read is an answer.
export const askForGood = async (person: PersonHere, question: string): Promise<boolean> =>
  (await drainInput(person.input)) && askHere(person, question, askYes);
