import {
  isContentProperties,
  type ContentProperties,
} from './content-properties';
import {
  applyMarkdownTextLayout,
  extractMarkdownTextLayout,
  parseMarkdownToTextDocument,
  serializeTextDocumentToMarkdown,
  type MarkdownConversionWarning,
  type MarkdownTextLayout,
} from '@w-sue/board-markdown-to-text';
import {
  Alignment,
  isBoardTextDocumentShape,
  isCommentThreads,
  remapCommentThreads,
  type BoardTextDocument,
  type CommentThread,
} from '@w-sue/board-common';
import type { CellId } from '@w-sue/board-core';
import { isFrameFileV2, type FrameFileV2 } from '../frames/frame-files';
import {
  DOCUMENT_FILE_SUFFIX,
  MARKDOWN_FILE_SUFFIX,
  baseName,
} from '../host/workspace-host';
export type { ContentProperties } from './content-properties';

/**
 * Standalone rich-text document: a peer of the canvas `.verd` file.
 * `id` is the workspace file identity — renames, moves, trash and restore
 * never change it; duplication and identity-colliding imports do, and keep
 * `text.id` in step.
 */
export interface DocumentFileV1 {
  comments?: CommentThread[];
  properties?: ContentProperties;
  format: 'verd-document';
  version: 1;
  id: CellId;
  title: string;
  text: BoardTextDocument;
}

export const MARKDOWN_FILE_ID_PREFIX = 'md:';

export const markdownFileId = (workspacePath: string): CellId =>
  `${MARKDOWN_FILE_ID_PREFIX}${workspacePath}`;

export const markdownPathFromFileId = (fileId: string): string | null =>
  fileId.startsWith(MARKDOWN_FILE_ID_PREFIX)
    ? fileId.slice(MARKDOWN_FILE_ID_PREFIX.length)
    : null;

export interface MarkdownFileMeta extends MarkdownTextLayout {
  frontmatter?: string;
  warnings: MarkdownConversionWarning[];
}

/**
 * First-class workspace Markdown document (`.md` / `.markdown`).
 * Persisted on disk as clean standard Markdown with zero VerdBoard JSON
 * boilerplate; `id` is deterministically derived from its workspace path.
 */
export interface MarkdownDocumentFile {
  format: 'verd-markdown';
  version: 1;
  id: CellId;
  title: string;
  text: BoardTextDocument;
  markdown?: MarkdownFileMeta;
}

/** Any editable rich-text document in a workspace (native JSON or Markdown). */
export type WorkspaceTextDocumentFile = DocumentFileV1 | MarkdownDocumentFile;

/** Every persistable workspace file. */
export type WorkspaceFile = FrameFileV2 | WorkspaceTextDocumentFile;

export const isDocumentFileV1 = (value: unknown): value is DocumentFileV1 => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as DocumentFileV1;
  return (
    candidate.format === 'verd-document' &&
    candidate.version === 1 &&
    (candidate.comments === undefined ||
      isCommentThreads(candidate.comments)) &&
    (candidate.properties === undefined ||
      isContentProperties(candidate.properties)) &&
    typeof candidate.id === 'string' &&
    !!candidate.id &&
    typeof candidate.title === 'string' &&
    isBoardTextDocumentShape(candidate.text) &&
    candidate.text.kind === 'block'
  );
};

export const isMarkdownDocumentFile = (
  value: unknown,
): value is MarkdownDocumentFile => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as MarkdownDocumentFile;
  return (
    candidate.format === 'verd-markdown' &&
    candidate.version === 1 &&
    typeof candidate.id === 'string' &&
    !!candidate.id &&
    typeof candidate.title === 'string' &&
    isBoardTextDocumentShape(candidate.text) &&
    candidate.text.kind === 'block'
  );
};

export const isTextDocumentFile = (
  value: unknown,
): value is WorkspaceTextDocumentFile =>
  isDocumentFileV1(value) || isMarkdownDocumentFile(value);

export const isWorkspaceFile = (value: unknown): value is WorkspaceFile =>
  isTextDocumentFile(value) || isFrameFileV2(value);

/**
 * Explains why a parsed value is not a usable document, for host and
 * session diagnostics. `null` means the value validates.
 */
export const documentFileDiagnostic = (value: unknown): string | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return 'Not a document file';
  const candidate = value as Partial<DocumentFileV1> & {
    format?: unknown;
    version?: unknown;
  };
  if (candidate.format !== 'verd-document')
    return `Unsupported format: ${String(candidate.format ?? 'missing')}`;
  if (candidate.comments !== undefined && !isCommentThreads(candidate.comments))
    return 'Document comments are malformed';
  if (
    candidate.properties !== undefined &&
    !isContentProperties(candidate.properties)
  )
    return 'Document properties must contain string tags and optional string status/source';
  if (candidate.version !== 1)
    return `Unsupported document version: ${String(candidate.version ?? 'missing')}`;
  if (typeof candidate.id !== 'string' || !candidate.id)
    return 'Document file is missing an identity';
  if (typeof candidate.title !== 'string') return 'Document title is invalid';
  if (!isBoardTextDocumentShape(candidate.text))
    return 'Document body is malformed';
  if (candidate.text.kind !== 'block')
    return 'Document body must be block text';
  return null;
};

/** A fresh document body: empty paragraph, left aligned. */
export const createDocumentText = (id: CellId): BoardTextDocument => ({
  schemaVersion: 1,
  id,
  kind: 'block',
  content: { type: 'doc', content: [{ type: 'paragraph' }] },
  plainText: '',
  align: Alignment.left,
});

export const createDocumentFile = (
  id: CellId,
  title = '未命名文档',
): DocumentFileV1 => ({
  format: 'verd-document',
  version: 1,
  id,
  title,
  text: createDocumentText(id),
});

export const createMarkdownDocumentFile = (
  workspacePath: string,
  title = workspaceFileDisplayName(baseName(workspacePath)) || '未命名文档',
): MarkdownDocumentFile => {
  const id = markdownFileId(workspacePath);
  return {
    format: 'verd-markdown',
    version: 1,
    id,
    title,
    text: createDocumentText(id),
    markdown: {
      bom: '',
      newline: '\n',
      trailingNewline: true,
      warnings: [],
    },
  };
};

export const parseWorkspaceMarkdownFile = (
  workspacePath: string,
  rawMarkdown: string,
): MarkdownDocumentFile => {
  const id = markdownFileId(workspacePath);
  const { layout, content } = extractMarkdownTextLayout(rawMarkdown);
  const parsed = parseMarkdownToTextDocument(content, { id });
  return {
    format: 'verd-markdown',
    version: 1,
    id,
    title: workspaceFileDisplayName(baseName(workspacePath)) || '未命名文档',
    text: parsed.document,
    markdown: {
      ...layout,
      ...(parsed.frontmatter !== undefined
        ? { frontmatter: parsed.frontmatter }
        : {}),
      warnings: parsed.warnings,
    },
  };
};

export const serializeWorkspaceMarkdownFile = (
  file: MarkdownDocumentFile,
): { content: string; warnings: MarkdownConversionWarning[] } => {
  const layout: MarkdownTextLayout = {
    bom: file.markdown?.bom ?? '',
    newline: file.markdown?.newline ?? '\n',
    trailingNewline: file.markdown?.trailingNewline ?? true,
  };
  const serialized = serializeTextDocumentToMarkdown(file.text, {
    frontmatter: file.markdown?.frontmatter,
  });
  return {
    content: applyMarkdownTextLayout(serialized.markdown, layout),
    warnings: serialized.warnings,
  };
};

export const serializeWorkspaceFile = (file: WorkspaceFile): string =>
  isMarkdownDocumentFile(file)
    ? serializeWorkspaceMarkdownFile(file).content
    : JSON.stringify(file, null, 2);

export const workspaceFileId = (file: WorkspaceFile): CellId =>
  file.format === 'verd-frame' ? file.frame.id : file.id;

export const workspaceFileTitle = (file: WorkspaceFile): string =>
  file.format === 'verd-frame'
    ? file.frame.name || '未命名画布'
    : file.title || '未命名文档';

/** Rename writes the title; the caller decides the matching path. */
export const renameDocumentFile = <T extends WorkspaceTextDocumentFile>(
  file: T,
  title: string,
): T => ({ ...file, title });

/** Independent copy: fresh file and body identities. */
export const duplicateDocumentFile = (
  file: DocumentFileV1,
  createId: () => string,
): DocumentFileV1 => {
  const clone = JSON.parse(JSON.stringify(file)) as DocumentFileV1;
  const id = createId();
  return {
    ...clone,
    id,
    text: { ...clone.text, id },
    ...(clone.comments
      ? { comments: remapCommentThreads(clone.comments, new Map(), createId) }
      : {}),
  };
};

/** Independent Markdown copy bound to its new workspace path. */
export const duplicateMarkdownDocumentFile = (
  file: MarkdownDocumentFile,
  targetPath: string,
): MarkdownDocumentFile => {
  const clone = JSON.parse(JSON.stringify(file)) as MarkdownDocumentFile;
  const id = markdownFileId(targetPath);
  return {
    ...clone,
    id,
    title: workspaceFileDisplayName(baseName(targetPath)) || clone.title,
    text: { ...clone.text, id },
  };
};

/**
 * Import-time identity repair: colliding ids get a fresh identity with
 * `text.id` kept in step; foreign ids pass through unchanged.
 */
export const remapImportedDocument = (
  file: DocumentFileV1,
  collide: (id: CellId) => boolean,
  createId: () => string,
): DocumentFileV1 => {
  if (!collide(file.id) && file.text.id === file.id) return file;
  const id = collide(file.id) ? createId() : file.id;
  return { ...file, id, text: { ...file.text, id } };
};

/** Deterministic file name from the title, deduplicated inside a dir. */
export const documentPathFor = (
  file: Pick<WorkspaceTextDocumentFile, 'title'>,
  dir: string,
  taken: ReadonlySet<string>,
  suffix: string = DOCUMENT_FILE_SUFFIX,
): string => {
  const title = (file.title || '未命名文档').replace(/[/\\]/g, '-');
  for (let index = 1; ; index += 1) {
    const name =
      index === 1 ? `${title}${suffix}` : `${title} ${index}${suffix}`;
    const candidate = dir ? `${dir}/${name}` : name;
    if (!taken.has(candidate)) return candidate;
  }
};

export const markdownPathFor = (
  title: string,
  dir: string,
  taken: ReadonlySet<string>,
  suffix: string = MARKDOWN_FILE_SUFFIX,
): string => documentPathFor({ title }, dir, taken, suffix);

export const documentDisplayName = (path: string) =>
  baseName(path).replace(/\.verd-doc\.json$/, '');

export function splitWorkspaceFileName(name: string) {
  const extension =
    /\.(?:verd-doc\.json|verd\.json|verd|markdown|md)$/i.exec(name)?.[0] ?? '';
  return { stem: name.slice(0, name.length - extension.length), extension };
}

/** Display a file's name without its format suffix. Paths keep their full name. */
export function workspaceFileDisplayName(name: string) {
  return splitWorkspaceFileName(name).stem || name;
}
