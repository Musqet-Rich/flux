import type { VNode, VNodeChild } from 'vue';
import { h } from 'vue';

import CodeBlock from '../components/CodeBlock.vue';
import InlineCode from '../components/InlineCode.vue';
import type { InlineNode } from './inline-markdown.ts';
import { inlineMarkdown } from './inline-markdown.ts';
import type { SharedPlace, SharedTarget } from './shared-path.ts';
import { sharedPath } from './shared-path.ts';
import type {
  MarkdownBlock,
  MarkdownCode,
  MarkdownListItem,
  MarkdownTable,
} from './tokenise-markdown.ts';
import { tokeniseMarkdown } from './tokenise-markdown.ts';

// Messages from both sides and the streaming bubble go through this: a small, deliberately partial
// Markdown renderer (engineering.md § Dependencies rejects a package for what ~100 lines cover)
// that builds VNodes with `h()` from the token tree. There is no `v-html` and no HTML string
// anywhere, so text from the agent can only ever become text nodes. Links open in a new tab
// with `noopener noreferrer`; only `http:`/`https:` URLs survive the inline pass.
//
// Given `links`, a path into the shared folder (ADR 0063 § 9.3, shared-path.ts) in plain text
// or as a whole code span becomes an in-app link to that file: its text is unchanged, so what
// the operator selects and copies is what the agent wrote. Outside a fenced block only; a path
// in a code block stays code.

export interface SharedLinks {
  place: SharedPlace;
  href: (target: SharedTarget) => string;
  open: (target: SharedTarget) => void;
}

const linkTo = (links: SharedLinks, target: SharedTarget, children: VNodeChild[]): VNode =>
  h(
    'a',
    {
      class: 'shared-path',
      href: links.href(target),
      onClick: (event: MouseEvent) => {
        // A modified click is the browser's (a new tab from the href); a plain one stays here.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        links.open(target);
      },
    },
    children,
  );

type Links = SharedLinks | null;

const plain = (value: string, links: Links, inLink: boolean): VNodeChild => {
  if (links === null || inLink) return value;
  const runs = sharedPath.split(value, links.place);
  if (runs.every((run) => !('target' in run))) return value;
  return runs.map((run) => ('target' in run ? linkTo(links, run.target, [run.text]) : run.text));
};

// Inline code copies on a tap (InlineCode.vue), except inside a link, where the tap is the
// link's: a span that both copied and opened a tab would do neither reliably.
const code = (value: string, links: Links, inLink: boolean): VNodeChild => {
  if (inLink) return h('code', value);
  const target = links === null ? null : sharedPath.match(value, links.place);
  if (links === null || target === null) return h(InlineCode, { text: value });
  return linkTo(links, target, [h('code', value)]);
};

const inlineNode = (node: InlineNode, links: Links, inLink = false): VNodeChild => {
  switch (node.kind) {
    case 'text':
      return plain(node.text, links, inLink);
    case 'code':
      return code(node.text, links, inLink);
    case 'strong':
    case 'em':
      return h(
        node.kind,
        node.children.map((child) => inlineNode(child, links, inLink)),
      );
    case 'link':
      return h(
        'a',
        { href: node.href, rel: 'noopener noreferrer', target: '_blank' },
        node.children.map((child) => inlineNode(child, links, true)),
      );
  }
};

const inlines = (text: string, links: Links): VNodeChild[] =>
  inlineMarkdown(text).map((node) => inlineNode(node, links));

// How a block's lines join. A message keeps its line breaks: agents wrap by hand and the phone is
// narrow anyway. A document wrapped at a fixed width for its source (the manual, `soft`) joins
// them with a space, so it reflows to the screen and a code span wrapped mid-way stays one span.
interface Flow {
  links: Links;
  soft: boolean;
}

const lines = (texts: string[], flow: Flow): VNodeChild[] =>
  flow.soft
    ? inlines(texts.join(' '), flow.links)
    : texts.flatMap((text, i) =>
        i === 0 ? inlines(text, flow.links) : [h('br'), ...inlines(text, flow.links)],
      );

const listItem = (item: MarkdownListItem, flow: Flow): VNode =>
  h(
    'li',
    item.nested === null
      ? lines(item.lines, flow)
      : [...lines(item.lines, flow), block(item.nested, flow)],
  );

// A block that is a component rather than a bare element: the Copy button keeps state.
const codeBlock = (node: MarkdownCode): VNode =>
  h(CodeBlock, { text: node.text, lang: node.lang, closed: node.closed });

// Cell alignment from the delimiter row becomes a `style`, the only attribute the renderer sets
// from the text, and it is one of three fixed values.
const table = (node: MarkdownTable, links: Links): VNode => {
  const cell = (tag: 'th' | 'td', text: string, column: number): VNode => {
    const align = node.align[column] ?? null;
    return h(tag, align === null ? null : { style: { textAlign: align } }, inlines(text, links));
  };
  const row = (tag: 'th' | 'td', texts: string[]): VNode =>
    h(
      'tr',
      texts.map((text, column) => cell(tag, text, column)),
    );
  return h('div', { class: 'table' }, [
    h('table', [
      h('thead', [row('th', node.header)]),
      h(
        'tbody',
        node.rows.map((texts) => row('td', texts)),
      ),
    ]),
  ]);
};

const block = (node: MarkdownBlock, flow: Flow): VNode => {
  const { links } = flow;
  if (node.kind === 'paragraph') return h('p', lines(node.lines, flow));
  if (node.kind === 'heading') {
    return h('p', { class: `heading h${node.level}` }, [h('strong', inlines(node.text, links))]);
  }
  if (node.kind === 'code') return codeBlock(node);
  if (node.kind === 'quote') return h('blockquote', lines(node.lines, flow));
  if (node.kind === 'table') return table(node, links);
  return h(
    node.ordered ? 'ol' : 'ul',
    node.items.map((item) => listItem(item, flow)),
  );
};

export const renderMarkdown = (text: string, links: Links = null, soft = false): VNode =>
  h(
    'div',
    { class: 'markdown' },
    tokeniseMarkdown(text).map((node) => block(node, { links, soft })),
  );
