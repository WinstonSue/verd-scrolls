# @w-sue/board-architecture

Architecture 领域模型、命令、校验、布局、关系与几何策略。不依赖 React 或其他领域。领域 kind 常量与数据类型从 board-core 移至本包。

最小编辑器从 npm 官方 registry 安装 @w-sue 包。安装完整产品的私有 @ylib 传递依赖时，需向仓库管理员获取读取权限，将令牌保存在用户级 .npmrc 或 CI secret。

```ini
@w-sue:registry=https://registry.npmjs.org/
@ylib:registry=https://packages.aliyun.com/6141c43fdd62cdb60fbbdbda/npm/npm-registry/
```

```bash
pnpm add @w-sue/board-core @w-sue/board-architecture
```

<!-- consumer-example -->

```ts
import { createCellRegistry, createCellRuntime } from '@w-sue/board-core';
import { createArchitecturePlugin, createArchitectureFrameSnapshot } from '@w-sue/board-architecture';
const registry = createCellRegistry({ plugins: [createArchitecturePlugin()] });
const snapshot = createArchitectureFrameSnapshot('frame', 'layer');
const runtime = createCellRuntime(snapshot, registry);
console.log(runtime.store.rootId);
```

独立调用 applyCellOperations、copyCellFragment、planCellPaste、frameScene、排列和路由等辅助函数时，显式传入同一个 registry。事务失败不改变状态、历史或通知。缺少插件会拒绝对应文件，不执行归一化或保存。

序列化字段不改名；FrameFileV2、DocumentFileV1 不升格式版本。完整契约见原生架构文档。
