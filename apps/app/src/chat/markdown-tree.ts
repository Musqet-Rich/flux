// What a formatted message is made of. Text in it is only ever text, HTML too.
export type Inline =
  | { kind: 'text' | 'code'; text: string }
  | { kind: 'strong' | 'em' | 'del'; inside: readonly Inline[] }
  // `href` has been through `safeLink`. `leadsTo` is said behind it.
  | { kind: 'link'; href: string; leadsTo?: string | undefined; inside: readonly Inline[] }
  | { kind: 'check'; isDone: boolean }
  | { kind: 'break' };

export interface Cell {
  align: 'center' | 'left' | 'right' | undefined;
  inside: readonly Inline[];
}

export type Block =
  | { kind: 'words'; inside: readonly Inline[] }
  | { kind: 'heading'; depth: number; inside: readonly Inline[] }
  | { kind: 'code'; language: string; text: string }
  // `start`: the number of the first item, if they have numbers.
  | { kind: 'list'; start: number | undefined; items: readonly (readonly Block[])[] }
  | { kind: 'table'; head: readonly Cell[]; rows: readonly (readonly Cell[])[] }
  | { kind: 'quote'; inside: readonly Block[] }
  | { kind: 'divider' };

export interface MarkdownPart {
  // Two parts with the same mark and the same links are drawn the same.
  mark: string;
  // Every address kept for later in the message, as one string that its parts share.
  links: string;
  block: Block;
}
