# @w-sue/board-layouts

## 接入

提供树与 DAG 布局，以及 `abstractStandardSide` 抽象方向辅助。

在项目 `.npmrc` 配置两个 scope：

```ini
@w-sue:registry=https://registry.npmjs.org/
@ylib:registry=https://packages.aliyun.com/6141c43fdd62cdb60fbbdbda/npm/npm-registry/
```

Verd 包从 npm 官方 registry 安装。完整产品包含私有 `@ylib/tabs` 传递依赖，需向仓库管理员获取读取权限，将令牌保存在用户级 `.npmrc` 或 CI secret。

```bash
pnpm add @w-sue/board-layouts@0.1.0
```

React 组件面向浏览器，支持 React 18/19；TypeScript 使用现代 Bundler 模块解析。ESM、CJS 与声明从 `dist` 加载，不导入 `src` 或未声明的深层路径。仓库开发的 Node/pnpm 要求不等同于浏览器运行时要求。

<!-- consumer-example -->

```ts
import { layoutDag } from '@w-sue/board-layouts';
const layout = layoutDag([{ id: 'a', width: 120, height: 60 }], []);
console.log(layout.positions.a);
```

画布容器必须有明确高度。独立文本/画布加载 `@w-sue/board-react-text/style.css`；`VerdFrame`/`WorkspaceApp` 加载 `@w-sue/verd-board-ui/style.css`（已包含文本样式）。

## API 与使用细节

It is used to implement the mind map automatic layout algorithm. Based on an independent algorithm, the mind map node layout logic can be decoupled from other functions. The automatic layout algorithm only focuses on the location distribution of nodes.

**Layout Classification**

1. Logical layout
1. Standard layout
1. Indent layout
1. Layout nesting

> Timeline and fishbone are not supported yet

**Algorithm Implementation**

The layout algorithm in this library mainly refers to the implementation ideas in the paper [Drawing Non-layered Tidy Trees in Linear Time], and has been appropriately transformed. The abstraction of nodes also follows the abstract implementation in the paper.

### Reference

For the paper, see: [https://github.com/Klortho/d3-flextree/tree/master/papers](<>)

open source library: [https://github.com/leungwensen/mindmap-layouts](https://github.com/leungwensen/mindmap-layouts)
