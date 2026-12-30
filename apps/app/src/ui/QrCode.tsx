import type { ReactElement } from 'react';

import { qrMatrix } from '../qr/qr-matrix.ts';
import { qrPath } from '../qr/qr-path.ts';
import { qrTables } from '../qr/qr-tables.ts';

const mostBytes = qrTables.byteCapacity(qrTables.maxVersion);

// A text for a camera. Dark on light in every theme, as many cameras read no other. One that is too
// long for a code has none, and the text itself is beside it.
export const QrCode = ({ text, label }: { text: string; label: string }): ReactElement | null => {
  if (new TextEncoder().encode(text).length > mostBytes) return null;
  const { size, path } = qrPath(qrMatrix(text));
  return (
    <svg
      className="qr"
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
};
