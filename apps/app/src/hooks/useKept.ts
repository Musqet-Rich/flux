import { useMemo } from 'react';

// What `make` makes of something, made again only when that is another.
export const useKept = <From, To>(from: From, make: (from: From) => To): To =>
  useMemo(() => make(from), [from, make]);
