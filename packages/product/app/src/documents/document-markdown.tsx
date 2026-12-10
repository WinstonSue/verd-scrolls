import { parseMarkdownClipboard } from '@w-sue/board-markdown-to-text';
import { DocumentMarkdownParserContext } from '@w-sue/board-react-text';
import type { ReactNode } from 'react';

const parseClipboard = (text: string, explicit: boolean) => {
  const parsed = parseMarkdownClipboard(text, explicit);
  return parsed?.warnings.length === 0 ? parsed.document : undefined;
};

export function DocumentMarkdownHost({ children }: { children: ReactNode }) {
  return (
    <DocumentMarkdownParserContext.Provider value={parseClipboard}>
      {children}
    </DocumentMarkdownParserContext.Provider>
  );
}
