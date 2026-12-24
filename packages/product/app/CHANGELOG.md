# @w-sue/verd-board-app

## 0.2.4

### Patch Changes

- 支持 Desktop 电脑间共享工作区、授权编辑和断线草稿恢复。首次启动自动打开个人工作区，工作区菜单保留系统介绍和文档编写推荐库入口。
- Updated dependencies
  - @w-sue/verd-board-ui@0.2.4

## 0.2.3

### Patch Changes

- Edit, search and link Markdown files directly in a workspace.
- Choose an Agent provider per workspace, including T3 Code and DeepSeek Harness. Test the selected model connection before starting a task.
- Review long quotes in a quieter comment composer and submit with the button or Cmd/Ctrl+Enter. Delete discussion threads from the comment menu.
- Open node tools from a canvas selection. Drilling into a group preserves the order of text and background shapes.
- View version status alongside history and retain results when switching workspaces.
- Test macOS release candidates in the separate VerdBoard Test app with isolated data.
- Support file-level and anchored comments in documents and canvases. Review replies, resolve or reopen threads, and preserve comments through workspace saves and history. Coordinate external editing with a workspace-wide lease.
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @sue/board-architecture@0.2.2
  - @sue/board-core@0.2.2
  - @sue/board-draw@0.2.2
  - @sue/board-layouts@0.2.1
  - @sue/board-mind@0.2.2
  - @sue/board-uml@0.2.2
  - @sue/board-workflow@0.2.2
  - @sue/board-react-actions@0.2.1
  - @sue/board-react-uml@0.2.3
  - @sue/verd-board-agent-patterns@0.2.3
  - @sue/board-common@0.2.1
  - @sue/board-react-text@0.2.3
  - @sue/verd-board-ui@0.2.3
  - @sue/verd-board-workspace@0.2.3
  - @sue/verd-board-file-workspace@0.2.1
  - @sue/board-markdown-to-text@0.2.2

## 0.2.2

### Patch Changes

- Open Quick Create files in main-window tabs. Improve file navigation, inline renaming, Markdown editing, resource previews, and file-scoped Agent actions.
- Updated dependencies
- Updated dependencies
- Updated dependencies
  - @sue/board-markdown-to-text@0.2.1
  - @sue/board-react-text@0.2.2
  - @sue/verd-board-workspace@0.2.2
  - @sue/verd-board-ui@0.2.2
  - @sue/board-react-uml@0.2.2

## 0.2.1

### Patch Changes

- Improve the Codex handoff and add reviewable AI suggestions for document edits, canvas nodes, and layout. Open new Quick Create documents in the current desktop window and expose the product app stylesheet for SDK consumers.
- Updated dependencies
  - @sue/board-core@0.2.1
  - @sue/board-react-text@0.2.1
  - @sue/verd-board-agent-patterns@0.2.1
  - @sue/verd-board-ui@0.2.1
  - @sue/verd-board-workspace@0.2.1
  - @sue/board-architecture@0.2.1
  - @sue/board-draw@0.2.1
  - @sue/board-mind@0.2.1
  - @sue/board-uml@0.2.1
  - @sue/board-workflow@0.2.1
  - @sue/board-react-uml@0.2.1

## 0.2.0

### Minor Changes

- Release VerdBoard 0.2.0 with workspace navigation and search, independent file editing and Quick Create, local Codex task review, and read-only bundled libraries.

### Patch Changes

- Updated dependencies
  - @sue/board-architecture@0.2.0
  - @sue/board-common@0.2.0
  - @sue/board-core@0.2.0
  - @sue/board-draw@0.2.0
  - @sue/board-layouts@0.2.0
  - @sue/board-markdown-to-text@0.2.0
  - @sue/board-mind@0.2.0
  - @sue/board-react-actions@0.2.0
  - @sue/board-react-text@0.2.0
  - @sue/board-react-uml@0.2.0
  - @sue/board-uml@0.2.0
  - @sue/board-workflow@0.2.0
  - @sue/verd-board-agent-patterns@0.2.0
  - @sue/verd-board-file-workspace@0.2.0
  - @sue/verd-board-ui@0.2.0
  - @sue/verd-board-workspace@0.2.0

## 0.1.0

Initial VerdBoard development baseline.

- Support portable project-folder workspaces shared by Desktop and a local Web editor. The Node HTTP/SSE service discovers the enclosing Git repository, scopes commits and restores to workspace files, keeps host sessions separate, and makes Agent setup explicit. Trashing files preserves committed Git history.
- Use .verd for new JSON canvas files and support opening existing .verd.json files. Desktop opens Markdown and canvas files from the system in independent windows. Visual Markdown editing saves to the original file.
