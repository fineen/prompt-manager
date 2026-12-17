# 原地编辑与标签输入提示 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 移除新建/编辑弹窗，改为详情区原地编辑，并在标签输入框中提供按已输入内容匹配的已有标签提示。

**Architecture:** 保持渲染层原生 HTML/CSS/JS 与现有 `window.promptAPI` 不变。`src/app.js` 增加显式编辑态、草稿快照与通用确认动作；`renderDetail()` 按编辑态输出表单或浏览视图，标签提示从 `state.prompts` 聚合计算后渲染在详情区标签输入框下方。存储层、IPC 与 preload 不改动。

**Tech Stack:** Electron 45、原生 HTML/CSS/JS、Node.js `node --test`、Electron 冒烟测试。

**说明：** 按项目规范，除非用户明确要求，否则不在本计划中执行 `git commit`。

---

### Task 1: 更新冒烟测试以描述新交互（Red）

**Files:**
- Modify: `tests/smoke.electron.js:1-221`

**Step 1: 替换新建/编辑相关辅助函数与断言**

- 删除 `isHidden('form-modal')` 相关逻辑，新增：
  - `hasEditableDetail()`：检查 `document.getElementById('detail-title-input')` 是否存在。
  - `isConfirmOpen()`：检查 `#confirm-modal` 是否未隐藏。
  - `setValue(id, value)` 继续用于 `detail-title-input`、`detail-content-input`、`field-tag`、`search-input`。
  - `pressEnterOnTag(value)` 继续操作 `#field-tag`。
  - `createPrompt()` 改为点击 `#btn-new`、等待 `hasEditableDetail()`、填入标题/正文/标签、点击 `#btn-edit-save`、等待退出编辑态。
- 新建用例：
  - 初始空状态断言保持不变，并断言 `document.getElementById('form-modal') === null`。
  - 点击新建后等待编辑态出现，断言空标题/正文时 `#btn-edit-save` 禁用且 `#detail-error` 包含 `必填`。
  - 仅填标题时保存仍禁用且错误提示包含 `提示词`。
  - 点击 `#btn-edit-cancel` 后退出编辑态并恢复 `.detail-empty`。
- 两条提示词测试数据调整为：
  - 「周报生成」标签 `['写作', '工作', '工作流']`
  - 「代码审查」标签 `['编程', '工作', 'Work']`
- 搜索、标签过滤、排序、复制计数断言保留；标签过滤后仍断言标签筛选可用。
- 原地编辑用例（编辑「周报生成」）：
  - 点击 `#detail [data-action="edit"]`，等待 `hasEditableDetail()`。
  - 断言标题输入值为 `周报生成`、正文输入值为 `contentA`、标签芯片为 `['写作', '工作', '工作流']`。
  - 标签提示检查：
    1. 在 `#field-tag` 输入 `工` 并派发 `input` 事件，因 `工作` 与 `工作流` 均已选中，`#tag-suggestions` 隐藏。
    2. 依次点击 `[data-remove-tag="2"]`、`[data-remove-tag="1"]`，使草稿标签只剩 `写作`。
    3. 输入 `工`，提示项应按使用次数排序为 `['工作', '工作流']` 且 `#tag-suggestions` 显示。
    4. 输入 `W`，提示项应为 `['Work']`（不区分大小写前缀匹配）。
    5. 输入 `W` 后触发 `#field-tag` 的 `blur()`，断言 `#tag-suggestions` 隐藏；点击移除新产生的 `W` 标签芯片。
    6. 重新聚焦并输入 `工`，点击提示项 `工作`，断言标签芯片为 `['写作', '工作']`、输入框被清空、提示列表隐藏、`document.activeElement.id === 'field-tag'`。
    7. 再次输入 `工`，提示项仅剩 `['工作流']`（已选的 `工作` 被排除），点击后标签为 `['写作', '工作', '工作流']`。
  - 通过 Enter 添加 `新标签` 并移除第 4 个芯片，断言标签恢复 `['写作', '工作', '工作流']`。
  - 修改标题为 `周报生成器`，点击 `#btn-edit-save`，等待退出编辑态，断言浏览态标题为 `周报生成器`、列表标题更新、使用次数仍为 `2`。
- 取消编辑用例：
  - 进入编辑态后修改标题为 `临时标题`，点击 `#btn-edit-cancel`，断言退出编辑态且标题仍为 `周报生成器`。
- 未保存切换确认用例：
  - 选中「代码审查」，进入编辑态，将标题输入改为 `临时修改`。
  - 点击左侧「周报生成器」列表项，等待确认弹窗打开，断言标题为 `放弃修改`、正文包含 `未保存`。
  - 点击 `#btn-confirm-cancel`，断言弹窗关闭且仍在编辑「代码审查」、标题输入仍为 `临时修改`。
  - 再次点击「周报生成器」列表项并点击 `#btn-confirm-ok`，断言弹窗关闭、退出编辑态、详情标题为 `周报生成器`，且列表中「代码审查」标题未被修改。
- 删除用例、落盘校验保留；落盘标签断言改为 `['写作', '工作', '工作流']`。
- 更新末尾 `console.log` 描述。

**Step 2: 运行冒烟测试确认失败**

Run: `npm run smoke`
Expected: FAIL（找不到 `#detail-title-input` 或 `#btn-edit-save`）

---

### Task 2: 移除新建/编辑弹窗并实现详情区原地编辑

**Files:**
- Modify: `src/index.html:42-66`（删除 `#form-modal`）
- Modify: `src/app.js`（状态、渲染、事件、保存/取消/确认逻辑）
- Modify: `src/styles.css`（移除表单弹窗相关样式，新增原地编辑样式）

**Step 1: 移除 `src/index.html` 中的 `#form-modal`**

保留 `#confirm-modal`、`#toast` 与脚本引用。

**Step 2: 重构 `src/app.js` 状态与元素引用**

- 删除表单相关元素引用（`formModal`、`formTitle`、`form`、`fieldTitle`、`fieldContent`、`formError`、`btnSave`、`btnCancel`），新增 `confirmTitle`。
- 状态改为：

```js
const state = {
  prompts: [],
  search: '',
  selectedTags: new Set(),
  sort: 'updated',
  selectedId: null,
  isEditing: false,
  editingId: null,
  draftTitle: '',
  draftContent: '',
  draftTags: [],
  originalDraft: { title: '', content: '', tags: [] },
  tagInput: '',
  confirmAction: null,
  toastTimer: null
};
```

**Step 3: 实现编辑态渲染与逻辑**

- `render()`：编辑态下不因筛选结果变化修改 `selectedId`，且不重绘详情区：

```js
function render() {
  pruneSelectedTags();
  const visible = getVisiblePrompts();
  if (!state.isEditing && !visible.some((prompt) => prompt.id === state.selectedId)) {
    state.selectedId = visible.length > 0 ? visible[0].id : null;
  }
  renderTagFilter();
  renderList(visible);
  if (!state.isEditing) renderDetail();
}
```

- `renderDetail()`：无选中且非编辑态输出空状态；编辑态输出原地表单：

```html
<div class="detail-header">
  <div class="detail-title-row">
    <input id="detail-title-input" class="detail-title-input" type="text" maxlength="200" placeholder="标题（必填）" autocomplete="off" value="..." />
  </div>
  <div class="detail-meta">
    <div class="tag-editor">
      <div id="tag-chips" class="tag-chips">...</div>
      <div class="tag-input-wrap">
        <input id="field-tag" class="tag-input" type="text" placeholder="输入标签后按 Enter 或逗号添加" autocomplete="off" />
        <div id="tag-suggestions" class="tag-suggestions hidden" role="listbox" aria-label="已有标签提示"></div>
      </div>
    </div>
  </div>
</div>
<div class="detail-body editing">
  <textarea id="detail-content-input" class="detail-content-input" placeholder="输入提示词正文…">...</textarea>
</div>
<div class="detail-footer editing">
  <p id="detail-error" class="form-error hidden"></p>
  <div class="detail-actions">
    <button type="button" class="btn" data-action="edit-cancel">取消</button>
    <button type="button" class="btn btn-primary" data-action="edit-save" id="btn-edit-save">保存</button>
  </div>
</div>
```

  动态值均经 `escapeHtml` 转义。
- `renderDraftTags()`：渲染 `#tag-chips` 中可移除标签（`data-remove-tag`），无 `#tag-chips` 时直接返回。
- 编辑辅助函数：
  - `startEdit(prompt)`：设置 `isEditing = true`、`editingId = prompt ? prompt.id : null`；新建时 `selectedId` 保持不变；填充草稿与 `originalDraft` 快照，清空 `tagInput`；执行 `render(); renderDetail();` 并聚焦 `#detail-title-input`。
  - `exitEdit()`：重置编辑相关状态为初始值。
  - `isDraftDirty()`：比较 `draftTitle`、`draftContent`、`draftTags` 与 `originalDraft`，并包含 `tagInput.trim() !== ''`。
  - `updateEditValidity()`：根据标题/正文是否为空设置 `#btn-edit-save.disabled` 与 `#detail-error` 文案（`请填写标题、提示词（必填）` 等）。
  - `showEditError(message)`：显示 `#detail-error`。
  - `commitTagInput()`：读取 `#field-tag` 当前值，按 `/[,，]/` 分隔、trim、过滤空串并去重追加到 `state.draftTags`，清空输入框与 `state.tagInput`，调用 `renderDraftTags()` 与 `renderTagSuggestions()`。
  - `handleSaveEdit()`：先 `commitTagInput()`，校验必填，调用 `api.update` 或 `api.create`，成功后 `replacePrompt(saved)`、`state.selectedId = saved.id`、`exitEdit()`、`render()` 并按新建/编辑显示 toast；失败时保留编辑态并显示错误信息。
  - `handleCancelEdit()`：直接 `exitEdit(); render();`。
  - `requestSelectPrompt(id)`：编辑态下若选中的是当前编辑项则直接返回；若有未保存修改，通过确认弹窗确认后放弃并切换，否则直接切换；浏览态直接切换并渲染。
  - `requestNewPrompt()`：编辑态下若有未保存修改先确认，确认或无需确认后调用 `startEdit(null)`；浏览态直接调用。
  - `requestCancelEdit()`（Esc 用）：有未保存修改时弹出确认，否则直接取消。
- 通用确认弹窗：
  - `openConfirm({ title, text, confirmLabel, onConfirm })` 设置 `state.confirmAction`、文案与按钮文字，显示弹窗并聚焦取消按钮。
  - `closeConfirm()` 清空 `state.confirmAction` 并隐藏弹窗。
  - `#btn-confirm-ok` 点击时禁用按钮，`await` 执行 `confirmAction`，最终恢复按钮并关闭弹窗。
  - 删除流程改为 `requestDelete(prompt)` 调用 `openConfirm({ title: '删除提示词', text: ... , confirmLabel: '删除', onConfirm: () => confirmDelete(prompt.id) })`；`confirmDelete(id)` 内部完成 `api.remove`、更新 `state.prompts` 与选中项、`render()` 与 toast。
- 事件委托：
  - `el.detail` 的 `click`：处理浏览态 `edit/delete/copy`；编辑态 `edit-cancel`、`edit-save`、`[data-remove-tag]`。
  - `el.detail` 的 `input`：`#detail-title-input` 更新 `state.draftTitle` 并校验；`#detail-content-input` 更新 `state.draftContent` 并校验；`#field-tag` 更新 `state.tagInput` 并刷新标签提示。
  - `el.detail` 的 `keydown`（`#field-tag`）：Enter/英文逗号/中文逗号提交标签；Backspace 在输入为空时删除最后一个草稿标签；Esc 在有提示列表时隐藏提示并阻止继续传播。
  - `el.detail` 的 `focusout`（`#field-tag`）：`commitTagInput()` 并隐藏提示列表；`focusin` 时根据当前输入刷新提示列表。
  - `el.detail` 的 `mousedown`：命中 `[data-suggestion-tag]` 或 `[data-remove-tag]` 时 `preventDefault()`，避免输入框失焦抢先提交。
  - `el.list` 点击改为调用 `requestSelectPrompt(item.dataset.id)`。
  - `#btn-new` 点击改为调用 `requestNewPrompt()`。
  - `document` 的 Escape：若确认弹窗打开则关闭；否则若处于编辑态则调用 `requestCancelEdit()`；保留 Cmd/Ctrl+F 聚焦搜索。
  - 删除旧的 `#prompt-form` 提交、旧标签输入框、旧取消/弹窗点击监听。

**Step 4: 更新 `src/styles.css`**

- 删除 `.modal-card label`、`.required`、`.input`、`.textarea` 等仅弹窗表单使用的样式。
- 保留并复用 `.tag-editor`、`.tag-chips`、`.tag-input`、`.chip-remove`、`.form-error`、`.modal-actions`。
- 新增：
  - `.detail-title-input`：占满标题行、无边框或透明边框、继承标题字号字重，聚焦时给出浅色边框与高亮。
  - `.detail-body.editing`：`display: flex; padding: 20px 24px;`。
  - `.detail-content-input`：`flex: 1; width: 100%; min-height: 240px; border: 1px solid var(--border); border-radius: 8px; padding: 12px 14px; resize: none; font: inherit; line-height: 1.75; outline: none;` 聚焦样式与现有输入一致。
  - `.detail-footer.editing`：`align-items: center;`，左侧错误提示 `margin: 0`。
  - `.tag-input-wrap`（`position: relative; flex: 1; min-width: 160px;`）与 `.tag-suggestions`（绝对定位下拉、白底、边框、圆角、阴影、最大高度约 180px 且可滚动）、`.tag-suggestion`（按钮样式、悬停高亮）。

**Step 5: 运行冒烟测试**

Run: `npm run smoke`
Expected: 与标签提示相关的断言仍可能 FAIL，其余原地新建/编辑/确认/删除流程应通过。

---

### Task 3: 实现标签输入提示

**Files:**
- Modify: `src/app.js`

**Step 1: 实现候选计算与渲染**

```js
function getTagSuggestionTags() {
  const query = state.tagInput.trim().toLowerCase();
  if (!query) return [];
  const counts = getTagCounts();
  const selected = new Set(state.draftTags.map((tag) => tag.toLowerCase()));
  return [...counts.keys()]
    .filter((tag) => !selected.has(tag.toLowerCase()) && tag.toLowerCase().startsWith(query))
    .sort(
      (a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b, 'zh-Hans-CN')
    );
}

function renderTagSuggestions() {
  const box = document.getElementById('tag-suggestions');
  if (!box) return;
  const suggestions = getTagSuggestionTags();
  if (suggestions.length === 0) {
    box.innerHTML = '';
    box.classList.add('hidden');
    return;
  }
  box.innerHTML = suggestions
    .map(
      (tag) =>
        `<button type="button" class="tag-suggestion" data-suggestion-tag="${escapeHtml(tag)}" role="option">${escapeHtml(tag)}</button>`
    )
    .join('');
  box.classList.remove('hidden');
}

function addTagFromSuggestion(tag) {
  if (!state.draftTags.includes(tag)) state.draftTags.push(tag);
  const input = document.getElementById('field-tag');
  state.tagInput = '';
  if (input) {
    input.value = '';
    input.focus();
  }
  renderDraftTags();
  renderTagSuggestions();
}
```

**Step 2: 接入事件**

- `#detail` 点击命中 `[data-suggestion-tag]` 时调用 `addTagFromSuggestion(button.dataset.suggestionTag)`，并 `event.preventDefault()`。
- `mousedown` 命中 `[data-suggestion-tag]` 时 `event.preventDefault()`，保持输入框焦点。
- 输入、聚焦、失焦、添加/移除标签后调用 `renderTagSuggestions()`。
- 确保 `renderTagSuggestions()` 在标签输入框不存在时安全返回。

**Step 3: 运行冒烟测试确认全部通过**

Run: `npm run smoke`
Expected: PASS，输出包含原地编辑与标签提示的冒烟通过信息。

---

### Task 4: 文档同步与最终验证

**Files:**
- Modify: `README.md`
- Verify: `docs/plans/2026-12-17-inline-editing-design.md`

**Step 1: 更新 `README.md`**

- 功能列表中说明新建/编辑均在右侧详情区原地完成、保存后恢复浏览态、未保存切换会确认。
- 标签功能说明补充：输入标签时按前缀提示已有标签（不区分大小写，排除已选，按使用次数排序），点击提示项即可添加。
- 检查项目结构、IPC 等描述仍与实现一致。

**Step 2: 运行全部验证**

```bash
npm test
npm run smoke
git diff --check
```

Expected:
- `npm test`：11 个测试全部通过（存储层未改动）。
- `npm run smoke`：通过。
- `git diff --check`：无输出、退出码 0。
- 检查 `git diff --stat` 与 `git status --short`，确认仅修改预期文件，无 `release/` 改动。

**Step 3: 汇报结果**

- 写明实际运行的命令与结果；若需提交、推送或创建 PR，请用户明确指示后再执行。
