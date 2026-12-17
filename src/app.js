'use strict';

const api = window.promptAPI;

const state = {
  prompts: [],
  search: '',
  selectedTags: new Set(),
  sort: 'updated',
  selectedId: null,
  editingId: null,
  draftTags: [],
  pendingDeleteId: null,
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
  formModal: document.getElementById('form-modal'),
  formTitle: document.getElementById('form-title'),
  form: document.getElementById('prompt-form'),
  fieldTitle: document.getElementById('field-title'),
  fieldContent: document.getElementById('field-content'),
  fieldTag: document.getElementById('field-tag'),
  tagChips: document.getElementById('tag-chips'),
  formError: document.getElementById('form-error'),
  btnSave: document.getElementById('btn-save'),
  btnCancel: document.getElementById('btn-cancel'),
  confirmModal: document.getElementById('confirm-modal'),
  confirmText: document.getElementById('confirm-text'),
  btnConfirmCancel: document.getElementById('btn-confirm-cancel'),
  btnConfirmOk: document.getElementById('btn-confirm-ok'),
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
      const tags = prompt.tags.map((tag) => `<span class="tag-badge">${escapeHtml(tag)}</span>`).join('');
      const usageClass = prompt.useCount > 0 ? 'usage' : 'usage zero';
      return `<li class="prompt-item${active}" data-id="${escapeHtml(prompt.id)}">
        <div class="prompt-item-title">${escapeHtml(prompt.title)}</div>
        <div class="prompt-item-tags">${tags}</div>
        <div class="prompt-item-meta">
          <span class="${usageClass}">使用 ${prompt.useCount} 次</span>
          <span class="time">${escapeHtml(formatTime(prompt.updatedAt))}</span>
        </div>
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

function renderDetail() {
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
  if (!visible.some((prompt) => prompt.id === state.selectedId)) {
    state.selectedId = visible.length > 0 ? visible[0].id : null;
  }
  renderTagFilter();
  renderList(visible);
  renderDetail();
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

/* 新建 / 编辑弹窗 */
function renderDraftTags() {
  el.tagChips.innerHTML = state.draftTags
    .map(
      (tag, index) =>
        `<span class="tag-badge editable">${escapeHtml(tag)}<button type="button" class="chip-remove" data-remove-tag="${index}" aria-label="移除标签 ${escapeHtml(tag)}">×</button></span>`
    )
    .join('');
}

function updateFormValidity() {
  const missing = [];
  if (!el.fieldTitle.value.trim()) missing.push('标题');
  if (!el.fieldContent.value.trim()) missing.push('提示词');
  el.btnSave.disabled = missing.length > 0;
  if (missing.length > 0) {
    el.formError.textContent = `请填写${missing.join('、')}（必填）`;
    el.formError.classList.remove('hidden');
  } else {
    el.formError.classList.add('hidden');
  }
}

function addTagsFromInput() {
  const pieces = el.fieldTag.value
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
  el.fieldTag.value = '';
  if (changed) renderDraftTags();
}

function openForm(prompt) {
  state.editingId = prompt ? prompt.id : null;
  state.draftTags = prompt ? [...prompt.tags] : [];
  el.formTitle.textContent = prompt ? '编辑提示词' : '新建提示词';
  el.fieldTitle.value = prompt ? prompt.title : '';
  el.fieldContent.value = prompt ? prompt.content : '';
  el.fieldTag.value = '';
  renderDraftTags();
  updateFormValidity();
  el.formModal.classList.remove('hidden');
  el.fieldTitle.focus();
}

function closeForm() {
  state.editingId = null;
  state.draftTags = [];
  el.formModal.classList.add('hidden');
}

/* 删除确认 */
function openConfirm(prompt) {
  state.pendingDeleteId = prompt.id;
  el.confirmText.textContent = `确定要删除“${prompt.title}”吗？删除后无法恢复。`;
  el.confirmModal.classList.remove('hidden');
  el.btnConfirmCancel.focus();
}

function closeConfirm() {
  state.pendingDeleteId = null;
  el.confirmModal.classList.add('hidden');
}

async function confirmDelete() {
  const id = state.pendingDeleteId;
  if (!id) return;
  const visibleBefore = getVisiblePrompts();
  const index = visibleBefore.findIndex((prompt) => prompt.id === id);
  el.btnConfirmOk.disabled = true;
  try {
    await api.remove(id);
    state.prompts = state.prompts.filter((prompt) => prompt.id !== id);
    closeConfirm();
    if (state.selectedId === id) {
      const visibleAfter = getVisiblePrompts();
      const nextIndex = Math.min(Math.max(index, 0), visibleAfter.length - 1);
      state.selectedId = visibleAfter.length > 0 ? visibleAfter[nextIndex].id : null;
    }
    render();
    showToast('已删除提示词');
  } catch (err) {
    closeConfirm();
    showToast(err.message || '删除失败', true);
  } finally {
    el.btnConfirmOk.disabled = false;
  }
}

/* 事件绑定 */
el.list.addEventListener('click', (event) => {
  const item = event.target.closest('.prompt-item');
  if (!item) return;
  state.selectedId = item.dataset.id;
  render();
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
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const prompt = state.prompts.find((p) => p.id === state.selectedId);
  if (!prompt) return;
  if (button.dataset.action === 'edit') openForm(prompt);
  else if (button.dataset.action === 'delete') openConfirm(prompt);
  else if (button.dataset.action === 'copy') handleCopy(prompt.id);
});

el.search.addEventListener('input', () => {
  state.search = el.search.value;
  render();
});

el.sort.addEventListener('change', () => {
  state.sort = el.sort.value;
  render();
});

el.btnNew.addEventListener('click', () => openForm(null));

el.fieldTitle.addEventListener('input', updateFormValidity);
el.fieldContent.addEventListener('input', updateFormValidity);

el.fieldTag.addEventListener('keydown', (event) => {
  if (event.isComposing) return;
  if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
    event.preventDefault();
    addTagsFromInput();
  } else if (event.key === 'Backspace' && el.fieldTag.value === '' && state.draftTags.length > 0) {
    state.draftTags.pop();
    renderDraftTags();
  }
});

el.fieldTag.addEventListener('blur', addTagsFromInput);

el.tagChips.addEventListener('mousedown', (event) => {
  if (event.target.closest('[data-remove-tag]')) event.preventDefault();
});

el.tagChips.addEventListener('click', (event) => {
  const button = event.target.closest('[data-remove-tag]');
  if (!button) return;
  state.draftTags.splice(Number(button.dataset.removeTag), 1);
  renderDraftTags();
});

el.form.addEventListener('submit', async (event) => {
  event.preventDefault();
  addTagsFromInput();
  const title = el.fieldTitle.value.trim();
  const content = el.fieldContent.value.trim();
  if (!title || !content) {
    updateFormValidity();
    return;
  }
  const payload = { title, content, tags: [...state.draftTags] };
  const isEdit = state.editingId !== null;
  el.btnSave.disabled = true;
  try {
    const saved = isEdit
      ? await api.update({ id: state.editingId, ...payload })
      : await api.create(payload);
    replacePrompt(saved);
    state.selectedId = saved.id;
    closeForm();
    render();
    showToast(isEdit ? '已保存修改' : '提示词已创建');
  } catch (err) {
    el.formError.textContent = err.message || '保存失败';
    el.formError.classList.remove('hidden');
    el.btnSave.disabled = !el.fieldTitle.value.trim() || !el.fieldContent.value.trim();
  }
});

el.btnCancel.addEventListener('click', closeForm);

el.formModal.addEventListener('click', (event) => {
  if (event.target === el.formModal) closeForm();
});

el.btnConfirmCancel.addEventListener('click', closeConfirm);
el.btnConfirmOk.addEventListener('click', confirmDelete);

el.confirmModal.addEventListener('click', (event) => {
  if (event.target === el.confirmModal) closeConfirm();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (!el.formModal.classList.contains('hidden')) closeForm();
    else if (!el.confirmModal.classList.contains('hidden')) closeConfirm();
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
