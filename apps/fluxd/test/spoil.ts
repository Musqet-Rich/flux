import { DatabaseSync } from 'node:sqlite';

// As a bad disk would, the entries that say one of these words. Gives the good ones.
export const spoil = ({ file }: { file: string }, ...words: string[]): string[] => {
  const db = new DatabaseSync(file);
  // With its quotes, as the random id of a box, which is in all of its entries, may hold the word.
  const said = words.map((word) => JSON.stringify(word));
  const good = said.map((word) =>
    String(db.prepare('SELECT text FROM entries WHERE instr(text, ?) > 0').get(word)?.['text']),
  );
  for (const word of said) {
    db.prepare("UPDATE entries SET text = '{' WHERE instr(text, ?) > 0").run(word);
  }
  db.close();
  return good;
};
