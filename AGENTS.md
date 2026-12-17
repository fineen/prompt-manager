# AGENTS.md

本文件面向在本仓库工作的 AI 编码代理。开始任何任务前请先完整阅读本文件与相关设计文档，并遵守用户当前的明确指令。

## 1. 开发流程：强制使用 Superpowers

本仓库的所有需求分析、功能开发、Bug 修复、重构、测试和文档变更，默认统一使用 **Superpowers** 开发流程（当前为 `superpowers` 4.x 技能集）。

每轮任务开始时，必须先调用 `using-superpowers` 技能，并按照「只要有 1% 可能适用就先调用」的原则选择后续技能，不得以任务简单、时间紧或「先做完再补」为由跳过。若运行环境未安装或未提供 Superpowers 技能，必须明确告知用户，并按下面的等价步骤手动执行，不得静默省略。

### 1.1 标准流程

1. **需求澄清与设计 — `brainstorming`**
   - 开始任何创造性工作（新功能、行为变更、新组件、结构调整）前必须调用。
   - 明确目标、约束、验收标准与备选方案；设计未经用户确认，不进入实现。
   - 需要留档的设计文档写入 `docs/plans/YYYY-MM-DD-<topic>-design.md`。

2. **编写实施计划 — `writing-plans`**
   - 需求确认后，将设计拆分为可独立验证的小任务。
   - 每个任务写明涉及文件、需要新增/修改的测试以及验证命令。
   - 实施计划写入 `docs/plans/YYYY-MM-DD-<topic>.md`（设计文档沿用 `-design.md` 后缀）。

3. **准备隔离工作区 — `using-git-worktrees`**
   - 开始功能开发或执行计划前，确认当前工作区状态干净、基线测试通过。
   - 需要与主工作区隔离时，创建独立 git worktree 进行开发，不直接污染主分支。

4. **执行计划 — `executing-plans` 或 `subagent-driven-development`**
   - 有书面计划并需要分阶段检查时使用 `executing-plans`。
   - 在当前会话逐任务推进并要求任务间审查时使用 `subagent-driven-development`。
   - 多个互不依赖的子任务可配合 `dispatching-parallel-agents`；禁止多个代理并行修改同一文件。

5. **测试驱动开发 — `test-driven-development`**
   - 实现任何功能或修复任何 Bug 前必须先写失败测试，遵循 Red → Green → Refactor。
   - 不得先写实现再补测试，也不得为了让测试通过而削弱断言。
   - 仅当变更完全不改变代码行为（纯文档、文案等）时可豁免。

6. **系统化调试 — `systematic-debugging`**
   - 遇到 Bug、测试失败或异常行为时，先调用该技能。
   - 先复现、收集证据并定位根因，再提出和验证修复；禁止凭猜测改代码。

7. **代码审查 — `requesting-code-review` / `receiving-code-review`**
   - 完成一个计划任务或较大功能后、合并前，使用 `requesting-code-review` 请求审查。
   - 收到审查意见后先使用 `receiving-code-review`，逐条核实、理解后再修改，不盲目照做。
   - 修复审查问题后需重新运行相关验证。

8. **收尾验证 — `verification-before-completion`**
   - 在宣称完成、提交或创建 PR 前必须调用，并实际运行相关验证命令、读取输出结果。
   - 未实际验证不得声称通过；验证失败或跳过的检查必须如实报告。
   - 若失败可能为既有问题，需在未修改的基线上复现确认后才能归因于环境或历史代码。

9. **完成分支 — `finishing-a-development-branch`**
   - 实现完成且测试通过后，按该技能给出合并、创建 PR、保留分支或清理等选项，并与用户确认后执行。
   - 未获用户明确要求时，不擅自合并、推送或删除分支。

10. **维护技能 — `writing-skills`**
    - 新增或修改本仓库使用的技能时调用。

### 1.2 流程裁剪规则

- 纯文档或纯配置修改可跳过 `test-driven-development`、`using-git-worktrees` 和代码审查，但仍需先澄清需求，并在结束前执行 `verification-before-completion`（检查 diff、核对文档与实现是否一致等）。
- 若用户明确要求跳过某一步，按用户指令执行，并在最终回复中说明跳过的步骤及潜在影响。
- 除此之外，不得裁剪流程；不确定某技能是否适用时，先调用再判断。

## 2. 项目结构与职责

- `main.js`：Electron 主进程。创建窗口、注册 IPC、负责数据读写与剪贴板操作。
- `preload.js`：通过 `contextBridge` 暴露 `window.promptAPI`（`list / create / update / remove / copy`）。
- `src/main/store.js`：纯 Node.js 存储模块，接收文件路径，不依赖 Electron，供主进程与单元测试共用。
- `src/index.html`、`src/styles.css`、`src/app.js`：原生静态渲染层，负责状态管理与 DOM 渲染，无构建步骤。
- `tests/store.test.js`：使用 `node --test` 的存储模块单元测试。
- `tests/smoke.electron.js`：Electron 端到端冒烟测试，使用临时 `userData` 目录。
- `docs/plans/`：设计文档与实施计划。
- `release/`：electron-builder 打包产物，已被 `.gitignore` 忽略，不要提交。

## 3. 编码与架构约定

- 使用 CommonJS（`require` / `module.exports`），文件顶部保留 `'use strict';`。
- 代码风格与现有文件保持一致：2 空格缩进、单引号、分号；用户可见文案使用中文。
- 不引入前端框架、打包器或新的运行时依赖。确需新增依赖时先说明理由并取得用户确认。
- 渲染层只能通过 `window.promptAPI` 访问数据，不得直接使用 Node.js 或 `ipcRenderer`。
- 必须保持 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`，不得为图方便放开安全配置。
- 新增 IPC 通道时：在 `main.js` 的 `registerIpc` 中按统一 `{ ok, data/error }` 包装注册，在 `preload.js` 中暴露对应方法，并在渲染层统一捕获错误。
- `src/main/store.js` 只能依赖 Node.js 内置模块；测试通过临时目录调用 `createStore(filePath)`，不得依赖真实用户数据目录。
- 校验分两层：渲染层禁用保存并提示，主进程/存储模块再次校验标题与正文必填、标签规范化（去空白、去空串、去重并保持顺序）。
- 落盘必须采用临时文件 + `rename` 的原子写入；保存失败时回滚内存状态；损坏的数据文件先重命名为 `prompts.json.corrupt-<时间戳>` 再以空库启动。
- 「复制提示词」必须在主进程完成：剪贴板写入成功后才将 `useCount` +1 并落盘；写入失败不计数。
- 渲染动态内容到 `innerHTML` 前必须经过 `escapeHtml` 转义，防止提示词内容注入。
- 复制计数不改变 `updatedAt`；更新提示词时保留 `createdAt` 与 `useCount`。

## 4. 测试与验证要求

- 改动前先运行基线测试，确认起点状态：

```bash
npm test
```

- 存储层功能与修复：先在 `tests/store.test.js` 中新增/修改会失败的测试，再修改 `src/main/store.js` 使其通过。
- 涉及界面、IPC 或交互流程的改动：同步更新 `tests/smoke.electron.js`，并运行：

```bash
npm test
npm run smoke
```

- 涉及打包配置的改动：验证 `npm run dist:arm64`，确认 `release/` 下生成对应 `dmg` 与 `zip`；`npm run dist` 会同时构建 arm64 与 x64。
- 冒烟测试应始终使用临时目录，不得读写真实路径 `~/Library/Application Support/prompt-manager/prompts.json`。
- 仅接受实际执行的检查结果；最终回复中应写明运行过的命令与结果，失败或未运行的检查必须明确说明。
- 提交前检查 `git diff --check`，避免空白字符错误。

## 5. 文档与变更同步

当行为、接口、数据结构、脚本或打包方式发生变化时，同步更新：

- `README.md`：面向使用者的功能、命令、数据与架构说明。
- `docs/plans/`：相关设计或实施计划（新增变更时先写设计文档）。
- 本文件：流程或工程约定变化时。

## 6. Git 与提交约定

- 遵循当前分支与 worktree 流程，不直接覆盖或丢弃用户未提交的改动。
- 提交信息使用 `类型: 中文摘要`，类型如 `feat`、`fix`、`docs`、`test`、`refactor`、`chore`。
- 不使用 `git commit --amend` 修改已有提交，不跳过 hooks，不在未获要求时强推或改写历史。
- 除非用户明确要求，否则不执行提交、推送或创建 PR；结束时按 `finishing-a-development-branch` 与用户确认后续操作。
