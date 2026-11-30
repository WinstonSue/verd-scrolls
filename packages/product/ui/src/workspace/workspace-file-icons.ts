import {
  Boxes,
  FileText,
  LayoutTemplate,
  Network,
  Workflow,
} from 'lucide-react';

export const workspaceDiagramIcons = {
  canvas: LayoutTemplate,
  mind: Network,
  workflow: Workflow,
  architecture: Boxes,
  'uml-class': Boxes,
  'uml-sequence': Workflow,
};

export function workspaceFileIcon(
  kind: 'document' | keyof typeof workspaceDiagramIcons,
) {
  return kind === 'document' ? FileText : workspaceDiagramIcons[kind];
}
