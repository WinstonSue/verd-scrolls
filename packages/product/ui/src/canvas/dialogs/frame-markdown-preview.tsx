import { useState } from 'react';
import { VmDialog } from '../../shared/components/vm-dialog';
import { WorkspaceButton } from '../../shared/workspace-design';
import { useI18n } from '../../i18n';

export function FrameMarkdownPreview({
  markdown,
  onDownload,
  onClose,
}: {
  markdown: string;
  onDownload(): void;
  onClose(): void;
}) {
  const { language } = useI18n();
  const zh = language === 'zh';
  const [copyState, setCopyState] = useState<
    'idle' | 'pending' | 'copied' | 'failed'
  >('idle');
  const copy = async () => {
    setCopyState('pending');
    try {
      await navigator.clipboard.writeText(markdown);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  };
  return (
    <VmDialog
      title={zh ? 'Markdown 预览' : 'Markdown preview'}
      closeLabel={zh ? '关闭' : 'Close'}
      className="frame-markdown-preview"
      restoreFocus={false}
      onClose={onClose}
      footer={
        <>
          <WorkspaceButton disabled={copyState === 'pending'} onClick={copy}>
            {zh ? '复制' : 'Copy'}
          </WorkspaceButton>
          <WorkspaceButton intent="primary" onClick={onDownload}>
            {zh ? '下载' : 'Download'}
          </WorkspaceButton>
        </>
      }
    >
      <textarea
        readOnly
        value={markdown}
        aria-label={zh ? 'Markdown 内容' : 'Markdown result'}
      />
      <div role="status">
        {copyState === 'copied' && (zh ? '已复制 Markdown' : 'Markdown copied')}
      </div>
      {copyState === 'failed' && (
        <div role="alert">
          {zh
            ? '无法复制 Markdown，可选中文本手动复制或下载文件。'
            : 'Could not copy Markdown. Select the text to copy it manually or download the file.'}
        </div>
      )}
    </VmDialog>
  );
}
