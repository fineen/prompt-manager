# 提示词管理器品牌与界面调整设计

日期：2026-12-17
目标平台：macOS（arm64 / x64）

## 需求

1. 工具栏「新建提示词」按钮前不再显示 `PromptManager`。
2. 更换适合「提示词管理器」工具的专属 Logo。
3. 软件名称统一为「提示词管理器」，并重新打包。

## 设计

- **工具栏**：移除 `src/index.html` 中的 `.app-title` 文本节点与 `src/styles.css` 对应样式，左侧只保留 `＋ 新建提示词` 主按钮。
- **名称**：页面 `<title>`、`BrowserWindow` 标题、`package.json` 的 `productName` 与 `author` 统一为「提示词管理器」；`appId` 与 `userData` 目录保持 `prompt-manager` 不变，避免影响已有数据。
- **Logo**：蓝紫渐变圆角方形背景，中央白色文档卡片包含 `>` 提示符、光标与文本行，右上角点缀星光；输出 `build/icon.png`（1024×1024）并通过 `iconutil` 生成 `build/icon.icns`。`package.json` 的 `build.mac.icon` 指向 `build/icon.icns`；开发模式通过 `app.dock.setIcon` 使用 `build/icon.png`。
- **打包**：`npm run dist` 同时生成 arm64 与 x64 的 dmg 和 zip，产物名以「提示词管理器」开头。

## 验证

- `tests/smoke.electron.js` 增加断言：页面标题为「提示词管理器」、工具栏左侧仅包含新建按钮且页面不包含 `PromptManager`。
- 运行 `npm test`、`npm run smoke` 与 `npm run dist`，确认 `release/` 下生成两种架构的 dmg 与 zip，且应用内包含自定义图标资源。
