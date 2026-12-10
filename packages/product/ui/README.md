# @w-sue/verd-board-ui

## 接入

VerdFrame 产品界面。新增 DocumentPage、文件树、标签组、图表库、工作区设置、回收站和外观偏好；VerdFrame 增加引用、工作区历史与宿主回调。

在项目 `.npmrc` 配置两个 scope：

```ini
@w-sue:registry=https://registry.npmjs.org/
@ylib:registry=https://packages.aliyun.com/6141c43fdd62cdb60fbbdbda/npm/npm-registry/
```

Verd 包从 npm 官方 registry 安装。完整产品包含私有 `@ylib/tabs` 传递依赖，需向仓库管理员获取读取权限，将令牌保存在用户级 `.npmrc` 或 CI secret。

```bash
pnpm add @w-sue/board-core@0.1.0 @w-sue/verd-board-ui@0.1.0 react react-dom
```

React 组件面向浏览器，支持 React 18/19；TypeScript 使用现代 Bundler 模块解析。ESM、CJS 与声明从 `dist` 加载，不导入 `src` 或未声明的深层路径。仓库开发的 Node/pnpm 要求不等同于浏览器运行时要求。

<!-- consumer-example -->

```tsx
import { useState } from 'react';
import { createCellStore, createFrameCell } from '@w-sue/board-core';
import { VerdFrame } from '@w-sue/verd-board-ui';
import '@w-sue/verd-board-ui/style.css';
export function Editor() {
  const [value, setValue] = useState(() => ({
    store: createCellStore(createFrameCell('root')),
  }));
  return <VerdFrame value={value} frameId="root" onChange={({ snapshot }) => setValue(snapshot)} onOpenFrame={() => {}} />;
}
```

画布容器必须有明确高度。独立文本/画布加载 `@w-sue/board-react-text/style.css`；`VerdFrame`/`WorkspaceApp` 加载 `@w-sue/verd-board-ui/style.css`（已包含文本样式）。

## Action 与导航接入

`VerdFrame`/`FrameEditor` controls consume the controller's shared Action source; domain plugins contribute `actions` and tool `actionId` references. User operation availability, toolbar/menu execution, shortcut help and command palette share the same definitions.

`DocumentPage.navigation` is `{requestId,target:WorkspaceTarget,signal?}` with `onNavigationResult`; old anchor-only requests are removed. `FrameLinkHost` delegates workspace link generation/activation, and `revealTarget` replaces legacy reveal props. Document changes may return actual host commit receipts so navigation waits for accepted edits. The product composes `@w-sue/board-react-actions`; standalone document surfaces do not acquire a board-renderer dependency.

`FrameDocumentEditingView` is re-exported for optional embedded-document adapters. `FrameDocumentReferences.captureEditingView` / `restoreEditingView` and the corresponding canvas controller methods carry opaque JSON view state; the workspace product waits for editor-ready, restores scroll and restores a caret only for matching content revisions. File tree, workspace menu, tabs/groups, library, trash, settings and banners consume the same semantic ActionSource; the canonical surface inventory is `packages/product/app/src/session/workspace-surface-actions.ts`.

## 主题外观

经典、缤纷、柔和、复古、清新均随应用外观选择深浅变体，画布只需选择一次主题。经典采用马卡龙粉彩，缤纷采用多巴胺高饱和种子，柔和浅色采用更淡的暖白底与跨度更大的莫兰迪灰彩。五主题六族按紫、红／玫、黄／赭、青绿、蓝、草绿／橄榄对应；主题 accent 独立保留各自主调。所有图元的未标记颜色（包括旧固定色）均跟随主题，只有明确标记的手动颜色保持固定；可逐字段恢复主题，Mind 分支也可恢复继承。画布背景保留独立来源规则；图像导出可选当前外观、浅色和深色。五个主题 ID 保持不变，未知 ID 回退经典；显式自定义背景和手动颜色保留，读取不回写文件。Mind 与普通画布共用六个风格色族和三档等级，节点保存族标识并随主题换色；Mind 仍可继承画布或显式选择主题。切换应用外观不修改文件或撤销历史。

## Source organization

`src/canvas` owns the product canvas composition, tools, properties, dialogs and presentation; `documents` owns document pages; `workspace` owns navigation and file management; `settings` owns settings pages. Cross-feature views, design primitives, drafts and preferences live in `shared`, with translations in `i18n`. Tests and feature styles live beside their implementation. The public API remains `src/index.ts`, and `style.css` resolves to the aggregate `src/styles/index.scss` during source development.

`CanvasPreview` keeps product plugin and appearance defaults while delegating the read-only runtime to `FrameCanvasPreview` from `@w-sue/board-react`.
