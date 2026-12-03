# @sue/verd-board-agent-patterns

## 0.2.3

### Patch Changes

- Inspect comment threads and apply reviewed content changes with per-thread replies. Require a workspace edit lease for external Agent writes and preserve transaction receipts for confirmation.

## 0.2.1

### Patch Changes

- Improve the Codex handoff and add reviewable AI suggestions for document edits, canvas nodes, and layout. Open new Quick Create documents in the current desktop window and expose the product app stylesheet for SDK consumers.

## 0.2.0

### Minor Changes

- Release VerdBoard 0.2.0 with workspace navigation and search, independent file editing and Quick Create, local Codex task review, and read-only bundled libraries.

## 0.1.0

Initial VerdBoard development baseline.

- Support portable project-folder workspaces shared by Desktop and a local Web editor. The Node HTTP/SSE service discovers the enclosing Git repository, scopes commits and restores to workspace files, keeps host sessions separate, and makes Agent setup explicit. Trashing files preserves committed Git history.
- Use .verd for new JSON canvas files and support opening existing .verd.json files. Desktop opens Markdown and canvas files from the system in independent windows. Visual Markdown editing saves to the original file.
