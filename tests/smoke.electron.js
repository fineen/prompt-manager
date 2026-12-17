'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, clipboard, BrowserWindow } = require('electron');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'prompt-manager-smoke-'));
app.setPath('appData', tmpRoot);

require('../main.js');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, timeout = 10000, label = '条件') {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const value = await fn();
    if (value) return value;
    await sleep(40);
  }
  throw new Error(`等待超时：${label}`);
}

let win;

function run(expression) {
  return win.webContents.executeJavaScript(expression, true);
}

function setValue(id, value) {
  return `(() => {
    const input = document.getElementById('${id}');
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`;
}

function pressEnterOnTag(value) {
  return `(() => {
    const input = document.getElementById('field-tag');
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  })()`;
}

function listTitles() {
  return run(`[...document.querySelectorAll('.prompt-item-title')].map((el) => el.textContent)`);
}

function isHidden(id) {
  return run(`document.getElementById('${id}').classList.contains('hidden')`);
}

function hasEditableDetail() {
  return run(`!!document.getElementById('detail-title-input')`);
}

function chipTexts() {
  return run(
    `[...document.querySelectorAll('#tag-chips .tag-badge')].map((el) => el.firstChild.textContent)`
  );
}

function suggestionTags() {
  return run(
    `[...document.querySelectorAll('#tag-suggestions .tag-suggestion')].map((el) => el.textContent)`
  );
}

function clickListItem(title) {
  return run(
    `[...document.querySelectorAll('.prompt-item')].find((el) => el.querySelector('.prompt-item-title').textContent === ${JSON.stringify(title)}).click()`
  );
}

async function createPrompt({ title, content, tags }) {
  await run(`document.getElementById('btn-new').click()`);
  await waitFor(hasEditableDetail, 3000, '原地新建编辑态打开');
  await run(setValue('detail-title-input', title));
  await run(setValue('detail-content-input', content));
  for (const tag of tags) await run(pressEnterOnTag(tag));
  assert.equal(await run(`document.getElementById('btn-edit-save').disabled`), false, '保存按钮应可用');
  await run(`document.querySelector('#detail [data-action="edit-save"]').click()`);
  await waitFor(async () => !(await hasEditableDetail()), 3000, '保存后退出编辑态');
}

async function main() {
  win = await waitFor(() => BrowserWindow.getAllWindows()[0], 10000, '窗口创建');
  await waitFor(
    () =>
      run(
        `document.readyState === 'complete' && !!document.getElementById('btn-new') && !document.getElementById('list-empty').classList.contains('hidden')`
      ),
    10000,
    '渲染层初始化'
  );
  assert.equal(await run(`document.title`), '提示词管理器');
  assert.equal(await run(`document.querySelector('.toolbar-left .app-title')`), null);
  assert.equal(await run(`document.querySelector('.toolbar-left').textContent.trim()`), '＋ 新建提示词');
  assert.equal(await run(`document.body.textContent.includes('PromptManager')`), false);
  assert.equal(await run(`document.getElementById('form-modal')`), null, '不应存在表单弹窗');
  assert.equal(await run(`document.getElementById('list-empty').textContent`), '还没有提示词，点击“新建提示词”开始');
  assert.match(await run(`document.querySelector('.detail-empty').textContent`), /从左侧选择一条提示词/);

  // 必填校验：空编辑态时保存按钮禁用并给出提示
  await run(`document.getElementById('btn-new').click()`);
  await waitFor(hasEditableDetail, 3000, '原地新建编辑态打开');
  assert.equal(await run(`document.getElementById('btn-edit-save').disabled`), true, '空表单时保存按钮应禁用');
  assert.match(await run(`document.getElementById('detail-error').textContent`), /必填/);
  await run(setValue('detail-title-input', '只有标题'));
  assert.equal(await run(`document.getElementById('btn-edit-save').disabled`), true);
  assert.match(await run(`document.getElementById('detail-error').textContent`), /提示词/);
  await run(`document.querySelector('#detail [data-action="edit-cancel"]').click()`);
  await waitFor(async () => !(await hasEditableDetail()), 3000, '取消退出编辑态');
  assert.match(await run(`document.querySelector('.detail-empty').textContent`), /从左侧选择一条提示词/);

  // 新建（标签支持中文逗号分隔）
  const contentA = '请根据以下要点生成周报：\n1. 完成事项\n2. 下周计划';
  await createPrompt({ title: '周报生成', content: contentA, tags: ['写作，工作', '工作流'] });
  assert.deepEqual(await listTitles(), ['周报生成']);
  assert.equal(await run(`document.querySelector('.prompt-item').textContent.trim()`), '周报生成');
  assert.equal(
    await run(`document.querySelectorAll('.prompt-item .tag-badge, .prompt-item .usage, .prompt-item .time').length`),
    0,
    '左侧列表只显示标题，不显示标签、使用次数和时间'
  );
  assert.equal(await run(`document.querySelector('.detail-title').textContent`), '周报生成');
  assert.equal(await run(`document.querySelector('.detail-usage strong').textContent`), '0');
  assert.deepEqual(
    await run(`[...document.querySelectorAll('.detail-tags .tag-badge')].map((el) => el.textContent)`),
    ['写作', '工作', '工作流']
  );

  await createPrompt({ title: '代码审查', content: '请审查以下代码并指出问题', tags: ['编程', '工作', 'Work'] });
  assert.deepEqual((await listTitles()).sort(), ['代码审查', '周报生成'].sort());
  assert.equal(await run(`document.querySelector('.detail-title').textContent`), '代码审查');

  // 关键词搜索：标题 / 标签 / 正文
  await run(setValue('search-input', '周报'));
  assert.deepEqual(await listTitles(), ['周报生成']);
  await run(setValue('search-input', '编程'));
  assert.deepEqual(await listTitles(), ['代码审查']);
  await run(setValue('search-input', '指出问题'));
  assert.deepEqual(await listTitles(), ['代码审查']);
  await run(setValue('search-input', '不存在的关键词'));
  assert.deepEqual(await listTitles(), []);
  assert.match(await run(`document.getElementById('list-empty').textContent`), /没有匹配/);
  await run(setValue('search-input', ''));
  assert.equal((await listTitles()).length, 2);

  // 标签过滤：多选 AND
  await run(
    `[...document.querySelectorAll('#tag-filter .tag-chip')].find((el) => el.dataset.filterTag === '工作').click()`
  );
  assert.equal((await listTitles()).length, 2);
  await run(
    `[...document.querySelectorAll('#tag-filter .tag-chip')].find((el) => el.dataset.filterTag === '写作').click()`
  );
  assert.deepEqual(await listTitles(), ['周报生成']);
  await run(
    `[...document.querySelectorAll('#tag-filter .tag-chip')].find((el) => el.dataset.filterTag === '').click()`
  );
  assert.equal((await listTitles()).length, 2);

  // 按使用次数排序 + 复制计数
  await run(`(() => {
    const select = document.getElementById('sort-select');
    select.value = 'usage';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await clickListItem('周报生成');
  await run(`document.querySelector('#detail [data-action="copy"]').click()`);
  await waitFor(async () => (await clipboard.readText()) === contentA, 3000, '剪贴板写入');
  await waitFor(
    async () => (await run(`document.querySelector('.detail-usage strong').textContent`)) === '1',
    3000,
    '使用次数更新'
  );
  assert.equal(await run(`document.getElementById('toast').textContent`), '已复制，使用次数 +1');
  assert.equal(await isHidden('toast'), false);
  assert.deepEqual(await listTitles(), ['周报生成', '代码审查']);
  assert.equal(await run(`document.querySelector('.prompt-item.active').textContent.trim()`), '周报生成');

  // 再次复制，计数累加
  await run(`document.querySelector('#detail [data-action="copy"]').click()`);
  await waitFor(
    async () => (await run(`document.querySelector('.detail-usage strong').textContent`)) === '2',
    3000,
    '使用次数累加到 2'
  );

  // 原地编辑 + 标签提示
  await run(`document.querySelector('#detail [data-action="edit"]').click()`);
  await waitFor(hasEditableDetail, 3000, '编辑态打开');
  assert.equal(await run(`document.getElementById('detail-title-input').value`), '周报生成');
  assert.equal(await run(`document.getElementById('detail-content-input').value`), contentA);
  assert.deepEqual(await chipTexts(), ['写作', '工作', '工作流']);
  assert.equal(await run(`document.getElementById('btn-edit-save').disabled`), false);

  // 编辑态下搜索/排序/标签筛选只刷新左侧列表，不打断草稿
  await run(setValue('detail-title-input', '草稿标题'));
  await run(setValue('search-input', '代码审查'));
  assert.deepEqual(await listTitles(), ['代码审查']);
  assert.equal(await run(`document.getElementById('detail-title-input').value`), '草稿标题');
  assert.equal(await run(`document.getElementById('detail-content-input').value`), contentA);
  await run(`(() => {
    const select = document.getElementById('sort-select');
    select.value = 'updated';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  assert.equal(await run(`document.getElementById('detail-title-input').value`), '草稿标题');
  await run(`(() => {
    const select = document.getElementById('sort-select');
    select.value = 'usage';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await run(
    `[...document.querySelectorAll('#tag-filter .tag-chip')].find((el) => el.dataset.filterTag === '工作').click()`
  );
  await run(
    `[...document.querySelectorAll('#tag-filter .tag-chip')].find((el) => el.dataset.filterTag === '').click()`
  );
  await run(setValue('search-input', ''));
  assert.equal((await listTitles()).length, 2);
  assert.deepEqual(await chipTexts(), ['写作', '工作', '工作流']);
  assert.equal(await run(`document.getElementById('detail-title-input').value`), '草稿标题');
  await run(setValue('detail-title-input', '周报生成'));

  // 已选中的标签不再提示
  await run(setValue('field-tag', '工'));
  assert.deepEqual(await suggestionTags(), []);
  assert.equal(await isHidden('tag-suggestions'), true);

  // 移除已选标签后，按使用次数排序提示
  await run(`document.querySelector('#tag-chips [data-remove-tag="2"]').click()`);
  await run(`document.querySelector('#tag-chips [data-remove-tag="1"]').click()`);
  assert.deepEqual(await chipTexts(), ['写作']);
  await run(setValue('field-tag', '工'));
  assert.equal(await isHidden('tag-suggestions'), false);
  assert.deepEqual(await suggestionTags(), ['工作', '工作流']);
  const suggestionWidths = await run(`(() => {
    const box = document.getElementById('tag-suggestions').getBoundingClientRect().width;
    const wrap = document.querySelector('.tag-input-wrap').getBoundingClientRect().width;
    return { box, wrap };
  })()`);
  assert.ok(suggestionWidths.box < suggestionWidths.wrap, '标签提示框应保持内容宽度，不与输入框等宽');

  // 前缀匹配不区分大小写
  await run(setValue('field-tag', 'W'));
  assert.deepEqual(await suggestionTags(), ['Work']);

  // Esc 只关闭提示列表，不退出编辑态
  await run(
    `document.getElementById('field-tag').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`
  );
  assert.equal(await isHidden('tag-suggestions'), true);
  assert.equal(await hasEditableDetail(), true);
  await run(setValue('field-tag', 'W'));
  assert.deepEqual(await suggestionTags(), ['Work']);

  // 输入框失焦后隐藏提示，并提交当前输入为新标签
  await run(
    `document.getElementById('field-tag').dispatchEvent(new FocusEvent('focusout', { bubbles: true }))`
  );
  assert.equal(await isHidden('tag-suggestions'), true);
  assert.deepEqual(await chipTexts(), ['写作', 'W']);
  await run(`document.querySelector('#tag-chips [data-remove-tag="1"]').click()`);
  assert.deepEqual(await chipTexts(), ['写作']);

  // 点击提示项添加标签，保持输入框焦点，已选标签从后续提示中排除
  await run(setValue('field-tag', '工'));
  const suggestionMousedownPrevented = await run(`(() => {
    const button = document.querySelector('#tag-suggestions [data-suggestion-tag="工作"]');
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    button.dispatchEvent(event);
    return event.defaultPrevented;
  })()`);
  assert.equal(suggestionMousedownPrevented, true, '提示项 mousedown 应阻止输入框失焦');
  await run(`document.querySelector('#tag-suggestions [data-suggestion-tag="工作"]').click()`);
  assert.deepEqual(await chipTexts(), ['写作', '工作']);
  assert.equal(await run(`document.getElementById('field-tag').value`), '');
  assert.equal(await isHidden('tag-suggestions'), true);
  assert.equal(await run(`document.activeElement.id`), 'field-tag');
  await run(setValue('field-tag', '工'));
  assert.deepEqual(await suggestionTags(), ['工作流']);
  await run(`document.querySelector('#tag-suggestions [data-suggestion-tag="工作流"]').click()`);
  assert.deepEqual(await chipTexts(), ['写作', '工作', '工作流']);

  // 手动新增并移除标签
  await run(pressEnterOnTag('新标签'));
  assert.deepEqual(await chipTexts(), ['写作', '工作', '工作流', '新标签']);
  await run(`document.querySelector('#tag-chips [data-remove-tag="3"]').click()`);
  assert.deepEqual(await chipTexts(), ['写作', '工作', '工作流']);

  await run(setValue('detail-title-input', '周报生成器'));
  await run(`document.querySelector('#detail [data-action="edit-save"]').click()`);
  await waitFor(async () => !(await hasEditableDetail()), 3000, '编辑保存后退出编辑态');
  assert.equal(await run(`document.querySelector('.detail-title').textContent`), '周报生成器');
  assert.deepEqual((await listTitles()).sort(), ['周报生成器', '代码审查'].sort());
  assert.equal(await run(`document.querySelector('.detail-usage strong').textContent`), '2');
  assert.deepEqual(
    await run(`[...document.querySelectorAll('.detail-tags .tag-badge')].map((el) => el.textContent)`),
    ['写作', '工作', '工作流']
  );

  // 取消编辑恢复原内容
  await run(`document.querySelector('#detail [data-action="edit"]').click()`);
  await waitFor(hasEditableDetail, 3000, '再次进入编辑态');
  await run(setValue('detail-title-input', '临时标题'));
  await run(`document.querySelector('#detail [data-action="edit-cancel"]').click()`);
  await waitFor(async () => !(await hasEditableDetail()), 3000, '取消编辑退出编辑态');
  assert.equal(await run(`document.querySelector('.detail-title').textContent`), '周报生成器');

  // Esc 无修改时直接退出编辑态
  await run(`document.querySelector('#detail [data-action="edit"]').click()`);
  await waitFor(hasEditableDetail, 3000, '进入编辑态测试 Esc 取消');
  await run(
    `document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`
  );
  await waitFor(async () => !(await hasEditableDetail()), 3000, 'Esc 退出编辑态');
  assert.equal(await run(`document.querySelector('.detail-title').textContent`), '周报生成器');

  // Esc 有未保存修改时先确认
  await run(`document.querySelector('#detail [data-action="edit"]').click()`);
  await waitFor(hasEditableDetail, 3000, '进入编辑态测试 Esc 确认');
  await run(setValue('detail-title-input', '临时标题2'));
  await run(
    `document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`
  );
  await waitFor(async () => !(await isHidden('confirm-modal')), 3000, 'Esc 未保存确认弹窗打开');
  assert.equal(await run(`document.getElementById('confirm-title').textContent`), '放弃修改');
  await run(`document.getElementById('btn-confirm-ok').click()`);
  await waitFor(() => isHidden('confirm-modal'), 3000, 'Esc 确认弹窗关闭');
  await waitFor(async () => !(await hasEditableDetail()), 3000, 'Esc 确认后退出编辑态');
  assert.equal(await run(`document.querySelector('.detail-title').textContent`), '周报生成器');

  // 未保存修改：点击其他提示词或新建时先确认
  await clickListItem('代码审查');
  await run(`document.querySelector('#detail [data-action="edit"]').click()`);
  await waitFor(hasEditableDetail, 3000, '编辑代码审查');
  await run(setValue('detail-title-input', '临时修改'));

  await clickListItem('周报生成器');
  await waitFor(async () => !(await isHidden('confirm-modal')), 3000, '未保存确认弹窗打开');
  assert.equal(await run(`document.getElementById('confirm-title').textContent`), '放弃修改');
  assert.match(await run(`document.getElementById('confirm-text').textContent`), /未保存/);
  await run(`document.getElementById('btn-confirm-cancel').click()`);
  await waitFor(() => isHidden('confirm-modal'), 3000, '取消确认关闭弹窗');
  assert.equal(await hasEditableDetail(), true, '取消确认后应留在编辑态');
  assert.equal(await run(`document.getElementById('detail-title-input').value`), '临时修改');

  // 标签输入框中待提交的文本也视为未保存修改
  await run(setValue('detail-title-input', '代码审查'));
  await run(setValue('field-tag', '工'));
  await clickListItem('周报生成器');
  await waitFor(async () => !(await isHidden('confirm-modal')), 3000, '待提交标签确认弹窗打开');
  assert.equal(await run(`document.getElementById('confirm-title').textContent`), '放弃修改');
  await run(`document.getElementById('btn-confirm-cancel').click()`);
  await waitFor(() => isHidden('confirm-modal'), 3000, '取消待提交标签确认');
  assert.equal(await hasEditableDetail(), true);
  assert.equal(await run(`document.getElementById('field-tag').value`), '工');
  await run(setValue('field-tag', ''));

  await run(setValue('detail-title-input', '临时修改'));
  await run(`document.getElementById('btn-new').click()`);
  await waitFor(async () => !(await isHidden('confirm-modal')), 3000, '新建前未保存确认打开');
  assert.equal(await run(`document.getElementById('confirm-title').textContent`), '放弃修改');
  await run(`document.getElementById('btn-confirm-cancel').click()`);
  await waitFor(() => isHidden('confirm-modal'), 3000, '取消新建确认');
  assert.equal(await hasEditableDetail(), true);
  assert.equal(await run(`document.getElementById('detail-title-input').value`), '临时修改');

  // 确认放弃后进入空白新建编辑态，取消新建回到原提示词
  await run(`document.getElementById('btn-new').click()`);
  await waitFor(async () => !(await isHidden('confirm-modal')), 3000, '新建前未保存确认再次打开');
  await run(`document.getElementById('btn-confirm-ok').click()`);
  await waitFor(() => isHidden('confirm-modal'), 3000, '新建确认弹窗关闭');
  await waitFor(
    async () => (await run(`document.getElementById('detail-title-input').value`)) === '',
    3000,
    '进入空白新建编辑态'
  );
  assert.deepEqual(await chipTexts(), []);
  assert.equal(await run(`document.getElementById('btn-edit-save').disabled`), true);
  await run(`document.querySelector('#detail [data-action="edit-cancel"]').click()`);
  await waitFor(async () => !(await hasEditableDetail()), 3000, '取消新建退出编辑态');
  assert.equal(await run(`document.querySelector('.detail-title').textContent`), '代码审查');
  assert.deepEqual((await listTitles()).sort(), ['周报生成器', '代码审查'].sort());

  // 确认放弃修改后切换到其他提示词
  await run(`document.querySelector('#detail [data-action="edit"]').click()`);
  await waitFor(hasEditableDetail, 3000, '再次编辑代码审查');
  await run(setValue('detail-title-input', '临时修改2'));
  await clickListItem('周报生成器');
  await waitFor(async () => !(await isHidden('confirm-modal')), 3000, '切换前未保存确认打开');
  await run(`document.getElementById('btn-confirm-ok').click()`);
  await waitFor(() => isHidden('confirm-modal'), 3000, '切换确认弹窗关闭');
  await waitFor(async () => !(await hasEditableDetail()), 3000, '放弃修改后退出编辑态');
  assert.equal(await run(`document.querySelector('.detail-title').textContent`), '周报生成器');
  assert.deepEqual((await listTitles()).sort(), ['周报生成器', '代码审查'].sort());

  // 删除：确认弹窗 + 自动选中相邻条目
  await clickListItem('代码审查');
  await run(`document.querySelector('#detail [data-action="delete"]').click()`);
  await waitFor(async () => !(await isHidden('confirm-modal')), 3000, '删除确认弹窗打开');
  assert.equal(await run(`document.getElementById('confirm-title').textContent`), '删除提示词');
  assert.match(await run(`document.getElementById('confirm-text').textContent`), /代码审查/);
  await run(`document.getElementById('btn-confirm-ok').click()`);
  await waitFor(() => isHidden('confirm-modal'), 3000, '删除确认弹窗关闭');
  await waitFor(async () => (await listTitles()).length === 1, 3000, '列表剩余 1 条');
  assert.deepEqual(await listTitles(), ['周报生成器']);
  assert.equal(await run(`document.querySelector('.detail-title').textContent`), '周报生成器');

  // 数据落盘校验
  const dataFile = path.join(tmpRoot, 'prompt-manager', 'prompts.json');
  const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  assert.equal(data.prompts.length, 1);
  assert.equal(data.prompts[0].title, '周报生成器');
  assert.equal(data.prompts[0].useCount, 2);
  assert.deepEqual(data.prompts[0].tags, ['写作', '工作', '工作流']);
  assert.equal(data.prompts[0].content, contentA);

  console.log('SMOKE PASS: 原地新建/编辑、必填校验、标签提示、未保存确认、搜索、标签过滤、排序、复制计数、删除、持久化');
}

main()
  .then(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    app.exit(0);
  })
  .catch((err) => {
    console.error('SMOKE FAIL:', err);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    app.exit(1);
  });
