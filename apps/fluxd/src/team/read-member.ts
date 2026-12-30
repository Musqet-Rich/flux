import type { Place, SessionRow } from '@flux/protocol';

import type { Titles } from './chat-pieces.ts';
import { fitParts } from './fit-parts.ts';
import { memberBlock } from './member-block.ts';
import { memberReports } from './member-reports.ts';
import { readChat } from './read-chat.ts';
import { readLimits } from './read-limits.ts';
import type { Reader, TeamAnswer } from './reader.ts';
import { countWords } from './count-words.ts';
import { team } from './team.ts';

// How long the sentences of Flux between the parts may get.
const forRest = 600;

// What was shown once is not new to the main agent any more, and makes room.
const forMore = ({ counts }: Reader): string =>
  counts ? 'Call flux_read for it again to see more.' : 'Only the main agent can get to these.';

// One session of the team: how it stands, its reports, and what was said in it lately.
export const readMember = (
  reader: Reader,
  titles: Titles,
  row: SessionRow,
  before?: Place,
): TeamAnswer => {
  const chat = readChat(reader, titles, row, before);
  const head = memberBlock.head(reader, row);
  const builders = team
    .openUnder(reader.log, row.session)
    .map((one) => memberBlock.line(reader, one));
  const reports = memberReports(reader, row);
  const about = [head, ...builders].join('\n');
  const fits = fitParts(reports, readLimits.answer - forRest - chat.length - about.length);
  const shown = reports.filter((one) => fits.has(one));
  const news = reports.filter(({ report }) => !report.isGiven);
  const shownNews = news.filter((one) => fits.has(one));
  const left = reports.length - shown.length;
  return {
    text: [
      [about, ...shown.map(({ text }) => text)].join('\n'),
      [
        ...(left > 0
          ? [`Reports not shown for lack of room: ${String(left)}. ${forMore(reader)}`]
          : []),
        ...(news.length > 0 ? [countWords(reader, news.length, shownNews.length)] : []),
        'What was said in it, the newest last:',
      ].join('\n'),
      chat,
    ].join('\n\n'),
    shown: shownNews.map(({ report }) => report.id),
  };
};
