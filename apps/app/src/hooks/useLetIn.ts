import { useEffect, useState } from 'react';

import type { Connection } from '../connection/connection.ts';
import { LetIn } from '../page/let-in.ts';

// Lets in a new member, for as long as what shows it is there. After that the link is worth nothing.
export const useLetIn = (connection: Connection): LetIn => {
  const [letIn] = useState(() => new LetIn(connection));
  useEffect(() => letIn.close, [letIn]);
  return letIn;
};
