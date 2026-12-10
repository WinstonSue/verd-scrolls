# @w-sue/board-markdown-to-text

## 接入

首次发布：Markdown 与独立 BoardTextDocument 双向转换，支持 CommonMark/GFM 并返回有损转换 warnings；修正发布后的声明入口。

在项目 `.npmrc` 配置两个 scope：

```ini
@w-sue:registry=https://registry.npmjs.org/
@ylib:registry=https://packages.aliyun.com/6141c43fdd62cdb60fbbdbda/npm/npm-registry/
```

Verd 包从 npm 官方 registry 安装。完整产品包含私有 `@ylib/tabs` 传递依赖，需向仓库管理员获取读取权限，将令牌保存在用户级 `.npmrc` 或 CI secret。

```bash
pnpm add @w-sue/board-markdown-to-text@0.1.0
```

React 组件面向浏览器，支持 React 18/19；TypeScript 使用现代 Bundler 模块解析。ESM、CJS 与声明从 `dist` 加载，不导入 `src` 或未声明的深层路径。仓库开发的 Node/pnpm 要求不等同于浏览器运行时要求。

<!-- consumer-example -->

```ts
import { parseMarkdownToTextDocument, serializeTextDocumentToMarkdown } from '@w-sue/board-markdown-to-text';
const { document, warnings } = parseMarkdownToTextDocument('# Title\n\nBody', {
  id: 'doc',
});
const result = serializeTextDocumentToMarkdown(document);
console.log(result.markdown, warnings, result.warnings);
```

画布容器必须有明确高度。独立文本/画布加载 `@w-sue/board-react-text/style.css`；`VerdFrame`/`WorkspaceApp` 加载 `@w-sue/verd-board-ui/style.css`（已包含文本样式）。
