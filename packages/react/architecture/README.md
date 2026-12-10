# @w-sue/board-react-architecture

完整 architecture UI 插件：渲染、交互、创建工具、属性、快捷键、设置与语言贡献。由 createArchitectureUIPlugin() 显式组合对应引擎，不通过 import 副作用注册。

最小编辑器从 npm 官方 registry 安装 @w-sue 包。安装完整产品的私有 @ylib 传递依赖时，需向仓库管理员获取读取权限，将令牌保存在用户级 .npmrc 或 CI secret。

```ini
@w-sue:registry=https://registry.npmjs.org/
@ylib:registry=https://packages.aliyun.com/6141c43fdd62cdb60fbbdbda/npm/npm-registry/
```

```bash
pnpm add @w-sue/board-core @w-sue/board-architecture @w-sue/board-react @w-sue/board-react-architecture react react-dom
```

只需四个 Board 包；共享文本、布局自动安装。不会引入其他领域、产品包或转换器。支持 React 18/19、ESM/CJS、严格 TypeScript 声明。

<!-- consumer-example -->

```tsx
import { useState } from 'react';
import { createArchitectureFrameSnapshot } from '@w-sue/board-architecture';
import { FrameEditor } from '@w-sue/board-react';
import { createArchitectureUIPlugin } from '@w-sue/board-react-architecture';
import '@w-sue/board-react/style.css';
import '@w-sue/board-react-architecture/style.css';
const plugins = [createArchitectureUIPlugin()];
export function Editor() {
  const [value, setValue] = useState(createArchitectureFrameSnapshot('frame', 'layer'));
  return (
    <div style={{ height: 600 }}>
      <FrameEditor plugins={plugins} value={value} onChange={(change) => setValue(change.snapshot)} />
    </div>
  );
}
```

FrameCanvas 的底层接入使用 createFramePluginSet(plugins) 后传入 pluginSet；预览、嵌套引用、图像导出复用同一个集合。FrameEditor 同时支持 adapter/onIntent、readonly 和外部 history。

必须加载 UI 核心和所用领域的公开 style.css；核心样式已包含内置富文本。Markdown/Mermaid 转换器由宿主另行安装，再通过 importers/exporters 注入。

完整契约见仓库原生文档《系统架构》《React 接入》和《SDK 接入与契约》。
