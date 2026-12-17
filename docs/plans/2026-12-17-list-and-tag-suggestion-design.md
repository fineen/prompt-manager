# 左侧列表精简与标签提示框宽度调整设计

## 背景

- 左侧提示词列表展示标题、标签、使用次数与更新时间，占用较多纵向空间。
- 标签输入提示框宽度跟随 `.tag-input-wrap` 撑满整行，短标签显示时留白过多。

## 设计

1. **左侧列表只显示标题**
   - `renderList` 仅渲染 `.prompt-item-title`，移除标签徽章、使用次数与更新时间节点。
   - 删除 `.prompt-item-title` 的下外边距及 `.prompt-item-tags`、`.prompt-item-meta` 样式。
   - 列表点击、选中高亮、搜索、标签筛选与排序逻辑保持不变。

2. **标签提示框按内容自适应宽度**
   - `.tag-suggestions` 由 `width: 100%` 改为 `width: max-content; max-width: 100%`，宽度随提示项内容收缩，超长时不超过输入框宽度。
   - `.tag-suggestion` 增加单行省略样式（`white-space: nowrap`、`overflow: hidden`、`text-overflow: ellipsis`），避免长标签换行或溢出。

## 验证

- 更新 `tests/smoke.electron.js`：
  - 断言左侧列表项文本仅为标题，且不含标签、使用次数、时间节点。
  - 断言标签提示框宽度小于 `.tag-input-wrap` 宽度。
- 运行 `npm test`、`npm run smoke` 与 `git diff --check`。
