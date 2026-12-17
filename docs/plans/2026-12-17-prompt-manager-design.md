# 提示词管理器（PromptManager）设计文档

> 注：新建 / 编辑弹窗已在 `2026-12-17-inline-editing-design.md` 中改为右侧详情区原地编辑，本文档对应章节仅保留为历史设计记录。

日期：2026-12-17
目标平台：macOS（arm64 / x64）
技术栈：Electron + 原生 HTML/CSS/JS（零构建）

## 1. 目标与范围

开发一个 Electron 桌面应用管理个人提示词：支持添加、编辑、删除提示词；字段包括标题、提示词正文、多个标签；支持关键词搜索、按标签过滤、按使用次数排序；查看提示词时展示使用次数与「复制提示词」按钮，点击复制后使用次数加 1。安装 npm 包与 Electron 二进制时使用国内镜像。

明确不做（YAGNI）：云同步、导入导出、多窗口、自动更新、自定义图标、应用签名/公证。

## 2. 架构

- `main.js`：Electron 主进程。创建 1120×720 单窗口；负责数据读写与剪贴板操作；通过 `ipcMain.handle` 暴露 IPC。
- `preload.js`：通过 `contextBridge` 暴露 `window.promptAPI`：`list / create / update / remove / copy`。窗口开启 `contextIsolation`、关闭 `nodeIntegration`。
- `src/main/store.js`：不依赖 Electron 的存储模块，接收文件路径，便于用 `node --test` 单测。
- `src/index.html`、`src/styles.css`、`src/app.js`：纯静态渲染层，负责状态管理与 DOM 渲染，无构建步骤。

### IPC 接口

| 通道 | 入参 | 返回 |
| --- | --- | --- |
| `prompts:list` | 无 | `Prompt[]` |
| `prompts:create` | `{ title, content, tags }` | `Prompt` |
| `prompts:update` | `{ id, title, content, tags }` | `Prompt` |
| `prompts:remove` | `id` | `{ ok: true }` |
| `prompts:copy` | `id` | 更新后的 `Prompt`（写剪贴板成功后 `useCount + 1` 并落盘） |

## 3. 数据模型与存储

存储文件：`app.getPath('userData')/prompts.json`（macOS 为 `~/Library/Application Support/prompt-manager/prompts.json`）。

```json
{
  "version": 1,
  "prompts": [
    {
      "id": "uuid",
      "title": "周报生成",
      "content": "请根据以下要点…",
      "tags": ["写作", "工作"],
      "useCount": 0,
      "createdAt": "2026-12-17T06:00:00.000Z",
      "updatedAt": "2026-12-17T06:00:00.000Z"
    }
  ]
}
```

规则：

- `id` 使用 `crypto.randomUUID()`。
- `tags` 为字符串数组：去首尾空白、忽略空串、去重。
- `title`、`content` 去空白后必须非空（渲染层与主进程双重校验）。
- 保存时更新 `updatedAt`；`create` 时 `useCount = 0`。
- 写入采用「写临时文件 → rename」原子写入。
- 文件不存在视为空库；JSON 解析失败或结构异常时，将原文件重命名为 `prompts.json.corrupt-<时间戳>` 备份后以空库启动，不静默丢数据。
- 「复制 + 计数 +1」在主进程完成：剪贴板写入成功后才递增并落盘，返回更新后的记录；写入失败不计数。

## 4. 界面与交互

整体：顶部工具栏 + 下方左右分栏。

### 顶部工具栏

- 左侧：应用标题、`+ 新建提示词` 主按钮。
- 中间：搜索框，占位符「搜索标题、内容或标签…」，输入即过滤，不区分大小写，匹配标题 / 正文 / 标签。
- 右侧：排序下拉框：「最近更新（默认）」「使用次数从高到低」。

### 左侧列表区（宽约 340px，可滚动）

- 标签筛选条：`全部` + 所有出现过的标签（显示数量）；支持多选，多选为 AND（同时包含），点 `全部` 清空筛选。
- 列表项：标题（超长省略）、标签徽章、`使用 N 次`、更新时间；选中项高亮。
- 空状态：无数据时「还没有提示词，点击新建开始」；筛选无结果时「没有匹配的提示词」。

### 右侧详情区

- 顶部：标题、标签徽章、`使用次数：N 次`、「编辑」「删除」按钮。
- 中部：完整正文，保留换行与空白，可区域内滚动。
- 底部：`复制提示词` 主按钮。点击后写入剪贴板、`useCount + 1` 落盘，界面立即更新使用次数并弹出 toast「已复制，使用次数 +1」；若按使用次数排序则列表实时重排。
- 未选中时显示占位提示。

### 新建 / 编辑弹窗

- 标题（必填）、提示词正文（多行文本域，必填）、标签（Enter 或逗号添加为徽章，点 × 移除，自动去重去空白）。
- 必填项为空时禁用保存并提示；`Esc` 关闭弹窗。

### 删除

- 自定义确认弹窗；确认后删除并自动选中相邻条目，没有则回到空状态。

## 5. 打包与国内镜像

项目根目录 `.npmrc`：

```
registry=https://registry.npmmirror.com
electron_mirror=https://npmmirror.com/mirrors/electron/
electron_builder_binaries_mirror=https://npmmirror.com/mirrors/electron-builder-binaries/
```

electron-builder 配置（`package.json` 的 `build` 字段）：

- `productName: PromptManager`，`appId: com.promptmanager.app`。
- `files`：`main.js`、`preload.js`、`src/**`。
- macOS 目标 `dmg` + `zip`，`identity: null`（未签名），使用 Electron 默认图标。
- 脚本：`dist:arm64`（`--mac --arm64`）、`dist:x64`（`--mac --x64`）、`dist`（顺序产出两种架构）；输出到 `release/`。
- 说明：arm64 包可在本机直接验证；x64 包可在 arm64 Mac 上交叉构建但无法本机运行验证；未签名应用在他人 Mac 首次需右键打开或 `xattr -cr`。

## 6. 错误处理

- 渲染层所有 IPC 调用统一 `try/catch`，失败时 toast 显示错误，界面状态不脏写。
- 主进程做参数校验（类型、必填）作为第二道防线。
- 写文件失败（如磁盘只读）返回明确错误。
- 复制失败不增加使用次数。

## 7. 验证

- `node --test` 覆盖 `src/main/store.js`：增删改查、使用次数递增、标签去重、必填校验、损坏文件备份、原子写入。
- 应用冒烟验证：新建 → 搜索 → 标签过滤 → 排序 → 复制计数 → 编辑 → 删除。
- 构建后确认 `release/` 下存在 arm64 与 x64 的 dmg 和 zip。
