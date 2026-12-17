'use strict';

const api = window.promptAPI;

const state = {
  prompts: [],
  search: '',
  selectedTags: new Set(),
  sort: 'updated',
  selectedId: null,
  isEditing: false,
  isSaving: false,
  editSession: 0,
  editingId: null,
  draftTitle: '',
  draftContent: '',
  draftTags: [],
  originalDraft: { title: '', content: '', tags: [] },
  tagInput: '',
  confirmAction: null,
  toastTimer: null
};

const el = {
  search: document.getElementById('search-input'),
  sort: document.getElementById('sort-select'),
  btnNew: document.getElementById('btn-new'),
  tagFilter: document.getElementById('tag-filter'),
  list: document.getElementById('prompt-list'),
  listEmpty: document.getElementById('list-empty'),
  detail: document.getElementById('detail'),
  confirmModal: document.getElementById('confirm-modal'),
  confirmTitle: document.getElementById('confirm-title'),
  confirmText: document.getElementById('confirm-text'),
  btnConfirmOk: document.getElementById('btn-confirm-ok'),
  btnConfirmCancel: document.getElementById('btn-confirm-cancel'),
  toast: document.getElementById('toast')
};

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const year = date.getFullYear() === now.getFullYear() ? '' : `${date.getFullYear()}-`;
  const day = `${year}${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function showToast(message, isError = false) {
  el.toast.textContent = message;
  el.toast.classList.toggle('error', isError);
  el.toast.classList.remove('hidden');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    el.toast.classList.add('hidden');
  }, 2200);
}

function replacePrompt(updated) {
  const index = state.prompts.findIndex((p) => p.id === updated.id);
  if (index === -1) state.prompts.push(updated);
  else state.prompts[index] = updated;
}

function getTagCounts() {
  const counts = new Map();
  for (const prompt of state.prompts) {
    for (const tag of prompt.tags) {
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }
  return counts;
}

function pruneSelectedTags() {
  const counts = getTagCounts();
  for (const tag of [...state.selectedTags]) {
    if (!counts.has(tag)) state.selectedTags.delete(tag);
  }
}

function getVisiblePrompts() {
  const keyword = state.search.trim().toLowerCase();
  const requiredTags = [...state.selectedTags];
  const visible = state.prompts.filter((prompt) => {
    if (requiredTags.length && !requiredTags.every((tag) => prompt.tags.includes(tag))) {
      return false;
    }
    if (!keyword) return true;
    return (
      prompt.title.toLowerCase().includes(keyword) ||
      prompt.content.toLowerCase().includes(keyword) ||
      prompt.tags.some((tag) => tag.toLowerCase().includes(keyword))
    );
  });

  visible.sort((a, b) => {
    if (state.sort === 'usage' && b.useCount !== a.useCount) {
      return b.useCount - a.useCount;
    }
    if (a.updatedAt !== b.updatedAt) {
      return a.updatedAt < b.updatedAt ? 1 : -1;
    }
    return a.title.localeCompare(b.title, 'zh-Hans-CN');
  });

  return visible;
}

function renderTagFilter() {
  const counts = getTagCounts();
  if (counts.size === 0) {
    el.tagFilter.innerHTML = '';
    return;
  }
  const tags = [...counts.keys()].sort(
    (a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b, 'zh-Hans-CN')
  );
  const parts = [
    `<button type="button" class="tag-chip${state.selectedTags.size === 0 ? ' active' : ''}" data-filter-tag="">全部</button>`
  ];
  for (const tag of tags) {
    const active = state.selectedTags.has(tag);
    parts.push(
      `<button type="button" class="tag-chip${active ? ' active' : ''}" data-filter-tag="${escapeHtml(tag)}"><span>${escapeHtml(tag)}</span><span class="tag-count">${counts.get(tag)}</span></button>`
    );
  }
  el.tagFilter.innerHTML = parts.join('');
}

function renderList(visible) {
  el.list.innerHTML = visible
    .map((prompt) => {
      const active = prompt.id === state.selectedId ? ' active' : '';
      return `<li class="prompt-item${active}" data-id="${escapeHtml(prompt.id)}">
        <div class="prompt-item-title">${escapeHtml(prompt.title)}</div>
      </li>`;
    })
    .join('');

  if (visible.length === 0) {
    el.listEmpty.textContent =
      state.prompts.length === 0 ? '还没有提示词，点击“新建提示词”开始' : '没有匹配的提示词';
    el.listEmpty.classList.remove('hidden');
  } else {
    el.listEmpty.classList.add('hidden');
  }
}

function buildEditableTagChips(tags) {
  return tags
    .map(
      (tag, index) =>
        `<span class="tag-badge editable">${escapeHtml(tag)}<button type="button" class="chip-remove" data-remove-tag="${index}" aria-label="移除标签 ${escapeHtml(tag)}">×</button></span>`
    )
    .join('');
}

function renderEditDetail() {
  const chips = buildEditableTagChips(state.draftTags);
  el.detail.innerHTML = `<div class="detail-header">
      <div class="detail-title-row">
        <input id="detail-title-input" class="detail-title-input" type="text" maxlength="200" autocomplete="off" placeholder="标题（必填）" value="${escapeHtml(state.draftTitle)}" />
      </div>
      <div class="detail-meta">
        <div class="tag-editor">
          <div id="tag-chips" class="tag-chips">${chips}</div>
          <div class="tag-input-wrap">
            <input id="field-tag" class="tag-input" type="text" placeholder="输入标签后按 Enter 或逗号添加" autocomplete="off" value="${escapeHtml(state.tagInput)}" />
            <div id="tag-suggestions" class="tag-suggestions hidden" role="listbox" aria-label="已有标签提示"></div>
          </div>
        </div>
      </div>
    </div>
    <div class="detail-body editing">
      <textarea id="detail-content-input" class="detail-content-input" placeholder="输入提示词正文…">${escapeHtml(state.draftContent)}</textarea>
    </div>
    <div class="detail-footer editing">
      <p id="detail-error" class="form-error hidden"></p>
      <div class="detail-actions">
        <button type="button" class="btn" data-action="edit-cancel">取消</button>
        <button type="button" class="btn btn-primary" id="btn-edit-save" data-action="edit-save">保存</button>
      </div>
    </div>`;
}

function renderDetail() {
  if (state.isEditing) {
    renderEditDetail();
    return;
  }

  const prompt = state.prompts.find((p) => p.id === state.selectedId);
  if (!prompt) {
    el.detail.innerHTML = `<div class="detail-empty">
      <div class="detail-empty-icon">📝</div>
      <p>从左侧选择一条提示词查看详情</p>
    </div>`;
    return;
  }

  const tags = prompt.tags.map((tag) => `<span class="tag-badge">${escapeHtml(tag)}</span>`).join('');
  el.detail.innerHTML = `<div class="detail-header">
      <div class="detail-title-row">
        <h1 class="detail-title">${escapeHtml(prompt.title)}</h1>
        <div class="detail-actions">
          <button type="button" class="btn btn-ghost" data-action="edit">编辑</button>
          <button type="button" class="btn btn-ghost danger" data-action="delete">删除</button>
        </div>
      </div>
      <div class="detail-meta">
        <div class="detail-tags">${tags}</div>
        <span class="detail-usage">使用次数：<strong>${prompt.useCount}</strong> 次</span>
      </div>
    </div>
    <div class="detail-body">
      <pre class="detail-content">${escapeHtml(prompt.content)}</pre>
    </div>
    <div class="detail-footer">
      <span class="detail-updated">最近更新：${escapeHtml(formatTime(prompt.updatedAt))}</span>
      <button type="button" class="btn btn-primary btn-copy" data-action="copy">复制提示词</button>
    </div>`;
}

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

async function handleCopy(id) {
  try {
    const updated = await api.copy(id);
    replacePrompt(updated);
    render();
    showToast('已复制，使用次数 +1');
  } catch (err) {
    showToast(err.message || '复制失败', true);
  }
}

/* 原地编辑 */
function renderDraftTags() {
  const chips = document.getElementById('tag-chips');
  if (!chips) return;
  chips.innerHTML = buildEditableTagChips(state.draftTags);
}

function getTagSuggestionTags() {
  const query = state.tagInput.trim().toLowerCase();
  if (!query) return [];
  const counts = getTagCounts();
  const selected = new Set(state.draftTags.map((tag) => tag.toLowerCase()));
  return [...counts.keys()]
    .filter((tag) => !selected.has(tag.toLowerCase()) && tag.toLowerCase().startsWith(query))
    .sort((a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b, 'zh-Hans-CN'));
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

function hideTagSuggestions() {
  const box = document.getElementById('tag-suggestions');
  if (!box) return;
  box.innerHTML = '';
  box.classList.add('hidden');
}

function commitTagInput() {
  const input = document.getElementById('field-tag');
  if (!input) return;
  const pieces = input.value
    .split(/[,，]/)
    .map((piece) => piece.trim())
    .filter(Boolean);
  let changed = false;
  for (const piece of pieces) {
    if (!state.draftTags.includes(piece)) {
      state.draftTags.push(piece);
      changed = true;
    }
  }
  input.value = '';
  state.tagInput = '';
  if (changed) renderDraftTags();
  renderTagSuggestions();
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

function updateEditValidity() {
  if (!state.isEditing) return;
  const btn = document.getElementById('btn-edit-save');
  const error = document.getElementById('detail-error');
  const missing = [];
  if (!state.draftTitle.trim()) missing.push('标题');
  if (!state.draftContent.trim()) missing.push('提示词');
  if (btn) btn.disabled = missing.length > 0;
  if (!error) return;
  if (missing.length > 0) {
    error.textContent = `请填写${missing.join('、')}（必填）`;
    error.classList.remove('hidden');
  } else {
    error.textContent = '';
    error.classList.add('hidden');
  }
}

function showEditError(message) {
  const error = document.getElementById('detail-error');
  if (!error) return;
  error.textContent = message;
  error.classList.remove('hidden');
}

function isDraftDirty() {
  const base = state.originalDraft;
  if (state.draftTitle !== base.title || state.draftContent !== base.content) return true;
  if (state.draftTags.length !== base.tags.length) return true;
  for (let i = 0; i < state.draftTags.length; i += 1) {
    if (state.draftTags[i] !== base.tags[i]) return true;
  }
  const input = document.getElementById('field-tag');
  const pending = input ? input.value : state.tagInput;
  return pending.trim() !== '';
}

function startEdit(prompt) {
  state.isEditing = true;
  state.isSaving = false;
  state.editSession += 1;
  state.editingId = prompt ? prompt.id : null;
  if (prompt) state.selectedId = prompt.id;
  state.draftTitle = prompt ? prompt.title : '';
  state.draftContent = prompt ? prompt.content : '';
  state.draftTags = prompt ? [...prompt.tags] : [];
  state.originalDraft = {
    title: state.draftTitle,
    content: state.draftContent,
    tags: [...state.draftTags]
  };
  state.tagInput = '';
  render();
  renderDetail();
  updateEditValidity();
  const titleInput = document.getElementById('detail-title-input');
  if (titleInput) titleInput.focus();
}

function exitEdit() {
  state.isEditing = false;
  state.isSaving = false;
  state.editingId = null;
  state.draftTitle = '';
  state.draftContent = '';
  state.draftTags = [];
  state.originalDraft = { title: '', content: '', tags: [] };
  state.tagInput = '';
}

function handleCancelEdit() {
  if (state.isSaving) return;
  exitEdit();
  render();
}

function setEditBusy(busy) {
  const cancelBtn = document.querySelector('#detail [data-action="edit-cancel"]');
  const saveBtn = document.getElementById('btn-edit-save');
  const titleInput = document.getElementById('detail-title-input');
  const contentInput = document.getElementById('detail-content-input');
  const tagInput = document.getElementById('field-tag');
  if (cancelBtn) cancelBtn.disabled = busy;
  if (titleInput) titleInput.disabled = busy;
  if (contentInput) contentInput.disabled = busy;
  if (tagInput) tagInput.disabled = busy;
  for (const removeBtn of document.querySelectorAll('#detail [data-remove-tag]')) {
    removeBtn.disabled = busy;
  }
  if (saveBtn) {
    if (busy) saveBtn.disabled = true;
    else saveBtn.disabled = !state.draftTitle.trim() || !state.draftContent.trim();
  }
}

async function handleSaveEdit() {
  if (!state.isEditing || state.isSaving) return;
  commitTagInput();
  const title = state.draftTitle.trim();
  const content = state.draftContent.trim();
  if (!title || !content) {
    updateEditValidity();
    return;
  }
  const payload = { title, content, tags: [...state.draftTags] };
  const isEdit = state.editingId !== null;
  const session = state.editSession;
  state.isSaving = true;
  setEditBusy(true);
  try {
    const saved = isEdit
      ? await api.update({ id: state.editingId, ...payload })
      : await api.create(payload);
    if (state.editSession !== session || !state.isEditing) return;
    replacePrompt(saved);
    state.selectedId = saved.id;
    exitEdit();
    render();
    showToast(isEdit ? '已保存修改' : '提示词已创建');
  } catch (err) {
    if (state.editSession !== session || !state.isEditing) return;
    updateEditValidity();
    showEditError(err.message || '保存失败');
  } finally {
    if (state.editSession === session) {
      state.isSaving = false;
      setEditBusy(false);
    }
  }
}

/* 确认弹窗 */
function openConfirm({ title, text, confirmLabel = '确定', onConfirm }) {
  state.confirmAction = onConfirm;
  el.confirmTitle.textContent = title;
  el.confirmText.textContent = text;
  el.btnConfirmOk.textContent = confirmLabel;
  el.confirmModal.classList.remove('hidden');
  el.btnConfirmCancel.focus();
}

function closeConfirm() {
  state.confirmAction = null;
  el.confirmModal.classList.add('hidden');
}

async function handleConfirmOk() {
  const action = state.confirmAction;
  if (!action) return;
  el.btnConfirmOk.disabled = true;
  try {
    await action();
  } catch (err) {
    showToast(err.message || '操作失败', true);
  } finally {
    el.btnConfirmOk.disabled = false;
    closeConfirm();
  }
}

function confirmDiscard(action) {
  openConfirm({
    title: '放弃修改',
    text: '当前修改尚未保存，是否放弃修改？',
    confirmLabel: '放弃修改',
    onConfirm: action
  });
}

function requestSelectPrompt(id) {
  if (state.isSaving) return;
  if (!state.isEditing) {
    state.selectedId = id;
    render();
    return;
  }
  if (state.editingId === id) return;
  const proceed = () => {
    state.selectedId = id;
    exitEdit();
    render();
  };
  if (isDraftDirty()) confirmDiscard(proceed);
  else proceed();
}

function requestNewPrompt() {
  if (state.isSaving) return;
  if (!state.isEditing) {
    startEdit(null);
    return;
  }
  const proceed = () => startEdit(null);
  if (isDraftDirty()) confirmDiscard(proceed);
  else proceed();
}

function requestCancelEdit() {
  if (!state.isEditing || state.isSaving) return;
  const proceed = () => {
    exitEdit();
    render();
  };
  if (isDraftDirty()) confirmDiscard(proceed);
  else proceed();
}

function requestDelete(prompt) {
  openConfirm({
    title: '删除提示词',
    text: `确定要删除“${prompt.title}”吗？删除后无法恢复。`,
    confirmLabel: '删除',
    onConfirm: () => confirmDelete(prompt.id)
  });
}

async function confirmDelete(id) {
  const visibleBefore = getVisiblePrompts();
  const index = visibleBefore.findIndex((prompt) => prompt.id === id);
  try {
    await api.remove(id);
    state.prompts = state.prompts.filter((prompt) => prompt.id !== id);
    if (state.selectedId === id) {
      const visibleAfter = getVisiblePrompts();
      const nextIndex = Math.min(Math.max(index, 0), visibleAfter.length - 1);
      state.selectedId = visibleAfter.length > 0 ? visibleAfter[nextIndex].id : null;
    }
    render();
    showToast('已删除提示词');
  } catch (err) {
    showToast(err.message || '删除失败', true);
  }
}

/* 事件绑定 */
el.list.addEventListener('click', (event) => {
  const item = event.target.closest('.prompt-item');
  if (!item) return;
  requestSelectPrompt(item.dataset.id);
});

el.tagFilter.addEventListener('click', (event) => {
  const chip = event.target.closest('[data-filter-tag]');
  if (!chip) return;
  const tag = chip.dataset.filterTag;
  if (!tag) {
    state.selectedTags.clear();
  } else if (state.selectedTags.has(tag)) {
    state.selectedTags.delete(tag);
  } else {
    state.selectedTags.add(tag);
  }
  render();
});

el.detail.addEventListener('click', (event) => {
  if (state.isSaving) return;
  const suggestion = event.target.closest('[data-suggestion-tag]');
  if (suggestion) {
    event.preventDefault();
    addTagFromSuggestion(suggestion.dataset.suggestionTag);
    return;
  }
  const removeTag = event.target.closest('[data-remove-tag]');
  if (removeTag) {
    const index = Number(removeTag.dataset.removeTag);
    if (Number.isInteger(index) && index >= 0 && index < state.draftTags.length) {
      state.draftTags.splice(index, 1);
      renderDraftTags();
      renderTagSuggestions();
    }
    return;
  }
  const button = event.target.closest('[data-action]');
  if (!button) return;
  if (state.isEditing) {
    if (button.dataset.action === 'edit-cancel') handleCancelEdit();
    else if (button.dataset.action === 'edit-save') handleSaveEdit();
    return;
  }
  const prompt = state.prompts.find((p) => p.id === state.selectedId);
  if (!prompt) return;
  if (button.dataset.action === 'edit') startEdit(prompt);
  else if (button.dataset.action === 'delete') requestDelete(prompt);
  else if (button.dataset.action === 'copy') handleCopy(prompt.id);
});

el.detail.addEventListener('mousedown', (event) => {
  if (event.target.closest('[data-suggestion-tag]') || event.target.closest('[data-remove-tag]')) {
    event.preventDefault();
  }
});

el.detail.addEventListener('input', (event) => {
  const target = event.target;
  if (target.id === 'detail-title-input') {
    state.draftTitle = target.value;
    updateEditValidity();
  } else if (target.id === 'detail-content-input') {
    state.draftContent = target.value;
    updateEditValidity();
  } else if (target.id === 'field-tag') {
    state.tagInput = target.value;
    renderTagSuggestions();
  }
});

el.detail.addEventListener('keydown', (event) => {
  if (event.target.id !== 'field-tag') return;
  if (event.isComposing) return;
  if (event.key === 'Escape') {
    const box = document.getElementById('tag-suggestions');
    if (box && !box.classList.contains('hidden')) {
      event.preventDefault();
      event.stopPropagation();
      hideTagSuggestions();
    }
    return;
  }
  if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
    event.preventDefault();
    commitTagInput();
  } else if (event.key === 'Backspace' && event.target.value === '' && state.draftTags.length > 0) {
    state.draftTags.pop();
    renderDraftTags();
    renderTagSuggestions();
  }
});

el.detail.addEventListener('focusin', (event) => {
  if (event.target.id !== 'field-tag') return;
  state.tagInput = event.target.value;
  renderTagSuggestions();
});

el.detail.addEventListener('focusout', (event) => {
  if (event.target.id !== 'field-tag') return;
  commitTagInput();
  hideTagSuggestions();
});

el.search.addEventListener('input', () => {
  state.search = el.search.value;
  render();
});

el.sort.addEventListener('change', () => {
  state.sort = el.sort.value;
  render();
});

el.btnNew.addEventListener('click', requestNewPrompt);

el.btnConfirmCancel.addEventListener('click', closeConfirm);
el.btnConfirmOk.addEventListener('click', handleConfirmOk);

el.confirmModal.addEventListener('click', (event) => {
  if (event.target === el.confirmModal) closeConfirm();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (!el.confirmModal.classList.contains('hidden')) closeConfirm();
    else if (state.isEditing) requestCancelEdit();
    return;
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
    event.preventDefault();
    el.search.focus();
    el.search.select();
  }
});

async function init() {
  try {
    state.prompts = await api.list();
  } catch (err) {
    showToast(err.message || '加载失败', true);
  }
  render();
}

init();
