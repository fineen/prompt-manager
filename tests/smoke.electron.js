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

function clickListItem(title) {
  return run(
    `[...document.querySelectorAll('.prompt-item')].find((el) => el.querySelector('.prompt-item-title').textContent === ${JSON.stringify(title)}).click()`
  );
}

async function createPrompt({ title, content, tags }) {
  await run(`document.getElementById('btn-new').click()`);
  await waitFor(async () => !(await isHidden('form-modal')), 3000, '新建弹窗打开');
  await run(setValue('field-title', title));
  await run(setValue('field-content', content));
  for (const tag of tags) await run(pressEnterOnTag(tag));
  assert.equal(await run(`document.getElementById('btn-save').disabled`), false, '保存按钮应可用');
  await run(`document.getElementById('btn-save').click()`);
  await waitFor(() => isHidden('form-modal'), 3000, '新建弹窗关闭');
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
  assert.equal(await run(`document.getElementById('list-empty').textContent`), '还没有提示词，点击“新建提示词”开始');
  assert.match(await run(`document.querySelector('.detail-empty').textContent`), /从左侧选择一条提示词/);

  // 必填校验：空表单时保存按钮禁用并给出提示
  await run(`document.getElementById('btn-new').click()`);
  await waitFor(async () => !(await isHidden('form-modal')), 3000, '新建弹窗打开');
  assert.equal(await run(`document.getElementById('btn-save').disabled`), true, '空表单时保存按钮应禁用');
  assert.match(await run(`document.getElementById('form-error').textContent`), /必填/);
  await run(setValue('field-title', '只有标题'));
  assert.equal(await run(`document.getElementById('btn-save').disabled`), true);
  assert.match(await run(`document.getElementById('form-error').textContent`), /提示词/);
  await run(`document.getElementById('btn-cancel').click()`);
  await waitFor(() => isHidden('form-modal'), 3000, '取消关闭弹窗');

  // 新建（标签支持中文逗号分隔）
  const contentA = '请根据以下要点生成周报：\n1. 完成事项\n2. 下周计划';
  await createPrompt({ title: '周报生成', content: contentA, tags: ['写作，工作'] });
  assert.deepEqual(await listTitles(), ['周报生成']);
  assert.equal(await run(`document.querySelector('.detail-title').textContent`), '周报生成');
  assert.equal(await run(`document.querySelector('.detail-usage strong').textContent`), '0');
  assert.deepEqual(
    await run(`[...document.querySelectorAll('.detail-tags .tag-badge')].map((el) => el.textContent)`),
    ['写作', '工作']
  );

  await createPrompt({ title: '代码审查', content: '请审查以下代码并指出问题', tags: ['编程', '工作'] });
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
  assert.match(await run(`document.querySelector('.prompt-item.active .usage').textContent`), /使用 1 次/);

  // 再次复制，计数累加
  await run(`document.querySelector('#detail [data-action="copy"]').click()`);
  await waitFor(
    async () => (await run(`document.querySelector('.detail-usage strong').textContent`)) === '2',
    3000,
    '使用次数累加到 2'
  );

  // 编辑：修改标题、标签去重
  await run(`document.querySelector('#detail [data-action="edit"]').click()`);
  await waitFor(async () => !(await isHidden('form-modal')), 3000, '编辑弹窗打开');
  assert.equal(await run(`document.getElementById('form-title').textContent`), '编辑提示词');
  assert.equal(await run(`document.getElementById('field-title').value`), '周报生成');
  await run(pressEnterOnTag('写作'));
  await run(pressEnterOnTag('新标签'));
  assert.deepEqual(
    await run(`[...document.querySelectorAll('#tag-chips .tag-badge')].map((el) => el.firstChild.textContent)`),
    ['写作', '工作', '新标签']
  );
  await run(`document.querySelector('#tag-chips [data-remove-tag="2"]').click()`);
  await run(setValue('field-title', '周报生成器'));
  await run(`document.getElementById('btn-save').click()`);
  await waitFor(() => isHidden('form-modal'), 3000, '编辑弹窗关闭');
  assert.equal(await run(`document.querySelector('.detail-title').textContent`), '周报生成器');
  assert.deepEqual((await listTitles()).sort(), ['周报生成器', '代码审查'].sort());
  assert.equal(await run(`document.querySelector('.detail-usage strong').textContent`), '2');

  // 删除：确认弹窗 + 自动选中相邻条目
  await clickListItem('代码审查');
  await run(`document.querySelector('#detail [data-action="delete"]').click()`);
  await waitFor(async () => !(await isHidden('confirm-modal')), 3000, '删除确认弹窗打开');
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
  assert.deepEqual(data.prompts[0].tags, ['写作', '工作']);
  assert.equal(data.prompts[0].content, contentA);

  console.log('SMOKE PASS: 新建、必填校验、搜索、标签过滤、排序、复制计数、编辑、删除、持久化');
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
