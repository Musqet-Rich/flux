import type { ReactElement } from 'react';
import { memo } from 'react';

import type { AnsiOutput, Piece } from '../terminal/ansi-output.ts';
import { ansiStyle } from '../terminal/ansi-style.ts';

// Drawn again only if something in it has changed. Pieces never change places, so each is known by
// where it stands.
const Pieces = memo(({ pieces }: { pieces: readonly Piece[] }): ReactElement => (
  <>
    {pieces.map(({ text, style }, at) => {
      const css = ansiStyle.css(style);
      return css === undefined ? (
        text
      ) : (
        // oxlint-disable-next-line react/no-array-index-key
        <span key={at} style={css}>
          {text}
        </span>
      );
    })}
  </>
));
Pieces.displayName = 'Pieces';

// What a command has said, with its colours. All of it is text, whatever it says.
export const AnsiText = ({ output: { blocks, open } }: { output: AnsiOutput }): ReactElement => (
  <>
    {blocks.map((pieces, at) => (
      // oxlint-disable-next-line react/no-array-index-key
      <Pieces key={at} pieces={pieces} />
    ))}
    <Pieces pieces={open} />
  </>
);
