import type { BoardTextDocument } from '@w-sue/board-common';
import { createContext } from 'react';
import { closeHistory } from '@tiptap/pm/history';
import { Slice } from '@tiptap/pm/model';
import type { EditorState, Selection } from '@tiptap/pm/state';
import { validateRichContent } from './document-rich-content';

export const DocumentMarkdownParserContext = createContext<
  ((source: string, explicit: boolean) => BoardTextDocument | undefined) | null
>(null);

export function isDocumentCodeSelection(selection: Selection): boolean {
  return (
    !!selection.$from.parent.type.spec.code ||
    !!selection.$to.parent.type.spec.code ||
    selection.$from.marks().some((mark) => mark.type.spec.code)
  );
}

function safeUrl(href: unknown, image: boolean): boolean {
  if (typeof href !== 'string' || !href.trim()) return false;
  const scheme = /^([a-z][a-z\d+.-]*):/i.exec(href.trim().replace(/\s/g, ''));
  return (
    !scheme ||
    (image
      ? /^(https?)$/i
      : /^(https?|ftps?|mailto|tel|callto|sms|cid|xmpp|verd)$/i
    ).test(scheme[1])
  );
}

/** Build the paste before dispatching so invalid fragments leave the editor intact. */
export function markdownPasteTransaction(
  state: EditorState,
  parsed: BoardTextDocument | undefined,
  selection = state.selection,
) {
  if (!parsed) return undefined;

  validateRichContent(parsed.content);
  const document = state.schema.nodeFromJSON(parsed.content);
  document.check();
  let safe = true;
  document.descendants((node) => {
    if (node.type.name === 'image' && !safeUrl(node.attrs['src'], true))
      safe = false;
    if (
      node.marks.some(
        (mark) =>
          mark.type.name === 'link' && !safeUrl(mark.attrs['href'], false),
      )
    )
      safe = false;
  });
  if (!safe) return undefined;

  const only = document.childCount === 1 ? document.firstChild : null;
  const inline =
    only?.type.name === 'paragraph' && selection.$from.parent.inlineContent;
  const content = inline ? only.content : document.content;
  if (!content.size || (only?.type.name === 'paragraph' && !only.content.size))
    return undefined;
  const tr = state.tr.setSelection(selection);
  tr.replaceSelection(new Slice(content, 0, 0));
  if (!tr.docChanged) return undefined;
  tr.doc.check();
  return closeHistory(tr)
    .setMeta('paste', true)
    .setMeta('uiEvent', 'paste')
    .scrollIntoView();
}
