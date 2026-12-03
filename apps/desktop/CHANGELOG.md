# desktop

## 0.2.3

- Review and reply to comments anchored to document text and canvas elements, or start a file-level discussion.
- Ask the local Agent to address selected comments and review its proposed changes and replies before applying them.
- Coordinate external Agent edits through workspace edit leases and improve diagram arrangement, routing, and appearance.

## 0.2.2

- Open Quick Create documents and diagrams in main-window tabs, with autosave and Save a Copy.
- Improve file navigation, system-tray actions, document editing, resource previews, and scoped AI Optimize.

## 0.2.1

- Open a Codex draft from Start Agent, and review AI suggestions for document edits, canvas nodes, and layout before applying them.
- Edit new Quick Create documents in a dialog in the current window. Opening independent files from the system continues to use a dedicated editor window.

## 0.2.0

- Add workspace navigation and search, Quick Create, and editing for independent files.
- Review local Codex tasks in the workspace and browse bundled libraries from Home.

## 0.1.0

Initial VerdBoard development baseline.

- Support portable project-folder workspaces shared by Desktop and a local Web editor. The Node HTTP/SSE service discovers the enclosing Git repository, scopes commits and restores to workspace files, keeps host sessions separate, and makes Agent setup explicit. Trashing files preserves committed Git history.
- Use .verd for new JSON canvas files and support opening existing .verd.json files. Desktop opens Markdown and canvas files from the system in independent windows. Visual Markdown editing saves to the original file.
