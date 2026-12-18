# 提示词管理器

提示词管理器是一个基于 Electron 的 macOS 桌面应用，用于在本地管理个人提示词。支持新建、编辑、删除、标签管理、关键词搜索、标签筛选、排序，以及一键复制提示词并自动累计使用次数。

数据完全保存在本机，不依赖网络或云服务，界面使用原生 HTML/CSS/JS，无构建步骤。

<p align="center">
  <img src="docs/images/screenshot.png" alt="提示词管理器主界面截图（含示例提示词）" width="880" />
</p>

<p align="center">主界面：左侧列表与标签筛选，右侧详情与一键复制（截图为示例数据）</p>

## 功能

- **提示词管理**：创建、编辑、删除提示词，标题与正文必填；新建与编辑都在右侧详情区原地完成，保存后恢复不可编辑的浏览态；编辑中存在未保存修改时切换提示词或新建会先弹出确认；删除前弹出确认。
- **标签**：为提示词添加多个标签（Enter 或逗号分隔），自动去空白、去重；输入标签时按前缀提示已有标签（不区分大小写，排除已选标签，按使用次数排序），点击提示项即可添加；支持多选标签按 AND 关联合并筛选。
- **搜索**：按标题、正文或标签实时过滤，不区分大小写。
- **排序**：支持按最近更新（默认）或使用次数从高到低排序。
- **复制计数**：在详情区点击「复制提示词」，写入系统剪贴板成功后将使用次数 +1 并持久化，界面实时更新。
- **数据安全**：原子写入（临时文件 + rename）；检测到损坏的数据文件时先备份为 `prompts.json.corrupt-<时间戳>`，再以空库启动。
- **界面与品牌**：软件名称为「提示词管理器」；工具栏直接提供「新建提示词」按钮，不重复显示应用名称；使用专属应用图标（`>` 提示符与文档卡片）；左侧提示词列表仅显示标题以节省空间；标签输入提示框按内容自适应宽度，不与输入框等宽。
- **国内镜像**：项目内置 `.npmrc`，安装依赖与 Electron/electron-builder 二进制时使用 npmmirror。

## 技术栈

- Electron 45（主进程 + 渲染进程）
- 原生 HTML / CSS / JavaScript（零构建、无前端框架）
- Node.js 内置测试运行器 `node --test`
- electron-builder 26（macOS `dmg` / `zip` 打包）

## 快速开始

环境要求：macOS，已安装 Node.js 与 npm。

```bash
npm install
npm start
```

`npm install` 会自动读取根目录的 `.npmrc` 使用国内镜像。首次安装 Electron 二进制文件耗时较长，属于正常现象。

## 常用脚本

| 命令 | 说明 |
| --- | --- |
| `npm start` | 启动 Electron 应用 |
| `npm test` | 运行 `src/main/store.js` 单元测试 |
| `npm run smoke` | 运行 Electron 端到端冒烟测试，使用临时数据目录，不触碰真实数据 |
| `npm run dist:arm64` | 构建 Apple Silicon（arm64）安装包 |
| `npm run dist:x64` | 构建 Intel（x64）安装包 |
| `npm run dist` | 依次构建 arm64 与 x64 安装包 |

## 项目结构

```text
.
├── main.js                         # Electron 主进程：窗口、IPC、剪贴板
├── preload.js                      # 通过 contextBridge 暴露 window.promptAPI
├── src/
│   ├── index.html                  # 页面结构
│   ├── styles.css                  # 界面样式
│   ├── app.js                      # 渲染层状态与交互
│   └── main/
│       └── store.js                # 存储模块（不依赖 Electron，便于单测）
├── build/
│   ├── icon.icns                   # macOS 应用图标（打包使用）
│   └── icon.png                    # 1024×1024 源图（主体 824×824 居中，符合 macOS 标准图标留白），开发时用于 Dock 图标
├── tests/
│   ├── store.test.js               # 存储模块单元测试
│   └── smoke.electron.js           # 完整交互冒烟测试
├── docs/
│   ├── images/
│   │   └── screenshot.png          # README 界面截图（示例数据）
│   └── plans/                      # 设计文档与实施计划
├── AGENTS.md                       # AI 编码代理规范与 Superpowers 开发流程
├── package.json
└── .npmrc
```

`release/` 为打包输出目录，已被 `.gitignore` 忽略。

## 数据存储

数据保存在：

```text
~/Library/Application Support/prompt-manager/prompts.json
```

文件结构：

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

- 写入采用「先写临时文件，再 rename 到目标路径」的原子方式，保存失败时回滚内存状态。
- 文件不存在时视为空库。
- JSON 解析失败或结构异常时，原文件会被重命名为 `prompts.json.corrupt-<时间戳>` 作为备份，应用以空库启动。
- `useCount` 仅在剪贴板写入成功后递增；复制失败不计数。

## 架构与 IPC

- `main.js` 负责创建 1120×720 的单窗口，处理文件读写与剪贴板操作，并注册 IPC。
- `preload.js` 只暴露 `window.promptAPI` 的 `list / create / update / remove / copy` 五个方法。
- 窗口开启 `contextIsolation` 与 `sandbox`，关闭 `nodeIntegration`；渲染层不能直接访问 Node.js。
- 每个 IPC 处理器统一返回 `{ ok: true, data }` 或 `{ ok: false, error }`，由 `preload.js` 解包并在失败时抛出 `Error`。
- 渲染层所有调用均有 `try/catch`，失败时通过 toast 或编辑区错误提示展示，不脏写界面状态。

| 通道 | 入参 | 数据 |
| --- | --- | --- |
| `prompts:list` | 无 | `Prompt[]` |
| `prompts:create` | `{ title, content, tags }` | 新建的 `Prompt` |
| `prompts:update` | `{ id, title, content, tags }` | 更新后的 `Prompt` |
| `prompts:remove` | `id` | `{ ok: true }` |
| `prompts:copy` | `id` | 递增使用次数后的 `Prompt` |

更完整的界面与交互规格见 `docs/plans/2026-12-17-inline-editing-design.md`（原地编辑与标签提示）与 `docs/plans/2026-12-17-prompt-manager-design.md`（基础架构与存储）。

## 开发流程

本项目统一使用 **Superpowers** 开发流程。开始任何修改前，请先阅读 `AGENTS.md`，并在任务开始时调用 `using-superpowers` 技能检查适用技能。

标准流程概览：

1. `brainstorming`：澄清需求、约束与验收标准，确认设计。
2. `writing-plans`：将设计拆分为可验证的小任务并写入计划文档。
3. `using-git-worktrees`：在干净的基线之上隔离开发。
4. `executing-plans` / `subagent-driven-development`：按计划或逐任务执行。
5. `test-driven-development`：先写失败测试，再实现功能；Bug 修复先走 `systematic-debugging`。
6. `requesting-code-review` / `receiving-code-review`：完成后请求审查并严谨处理反馈。
7. `verification-before-completion`：实际运行 `npm test`、`npm run smoke` 等验证并确认输出。
8. `finishing-a-development-branch`：测试通过后决定合并、PR 或清理分支。

## 打包说明

- 通过 `electron-builder` 输出到 `release/`，产物命名形如 `提示词管理器-1.0.0-arm64.dmg`、`提示词管理器-1.0.0-x64.zip`。
- 应用未签名（`identity: null`），使用自定义图标 `build/icon.icns`。
- 未签名应用在其他 Mac 上首次打开时，需要右键选择「打开」，或执行：

```bash
xattr -cr /Applications/提示词管理器.app
```

- arm64 包可在 Apple Silicon 本机验证；x64 包可在 Apple Silicon 上交叉构建，发布前建议在 Intel Mac 上实际运行验证。

## License

MIT
