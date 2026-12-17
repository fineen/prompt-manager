'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createStore, normalizeTags } = require('../src/main/store');

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prompt-manager-test-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('normalizeTags 去空白、去空串、去重并保持顺序', () => {
  assert.deepEqual(normalizeTags(['  写作 ', '工作', '', '  ', '写作', 42, '工作']), ['写作', '工作']);
  assert.deepEqual(normalizeTags('不是数组'), []);
  assert.deepEqual(normalizeTags(undefined), []);
});

test('文件不存在时返回空列表', () => {
  withTempDir((dir) => {
    const store = createStore(path.join(dir, 'prompts.json'));
    assert.deepEqual(store.list(), []);
  });
});

test('create 生成完整记录、持久化并清理临时文件', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'nested', 'prompts.json');
    const store = createStore(file);
    const created = store.create({ title: '  周报生成 ', content: ' 请生成周报 ', tags: ['写作', '工作', '写作', ''] });

    assert.match(created.id, /^[0-9a-f-]{36}$/);
    assert.equal(created.title, '周报生成');
    assert.equal(created.content, '请生成周报');
    assert.deepEqual(created.tags, ['写作', '工作']);
    assert.equal(created.useCount, 0);
    assert.ok(created.createdAt);
    assert.equal(created.updatedAt, created.createdAt);

    const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(onDisk.version, 1);
    assert.equal(onDisk.prompts.length, 1);
    assert.deepEqual(onDisk.prompts[0], created);

    const reloaded = createStore(file);
    assert.deepEqual(reloaded.list(), [created]);

    const leftovers = fs.readdirSync(path.dirname(file)).filter((name) => name.endsWith('.tmp'));
    assert.deepEqual(leftovers, []);
  });
});

test('create 校验必填项', () => {
  withTempDir((dir) => {
    const store = createStore(path.join(dir, 'prompts.json'));
    assert.throws(() => store.create({ title: '   ', content: '内容' }), /标题不能为空/);
    assert.throws(() => store.create({ title: '标题', content: '' }), /提示词内容不能为空/);
    assert.throws(() => store.create({}), /标题不能为空/);
    assert.deepEqual(store.list(), []);
  });
});

test('list 返回副本，修改不影响内部数据', () => {
  withTempDir((dir) => {
    const store = createStore(path.join(dir, 'prompts.json'));
    const created = store.create({ title: '标题', content: '内容', tags: ['a'] });
    const listed = store.list();
    listed[0].title = '被修改';
    listed[0].tags.push('b');
    assert.equal(store.list()[0].title, '标题');
    assert.deepEqual(store.list()[0].tags, ['a']);
    assert.equal(store.get(created.id).title, '标题');
  });
});

test('update 更新字段并保留使用次数，id 不存在时报错', () => {
  withTempDir((dir) => {
    const store = createStore(path.join(dir, 'prompts.json'));
    const created = store.create({ title: '旧标题', content: '旧内容', tags: ['a'] });
    store.incrementUsage(created.id);
    store.incrementUsage(created.id);

    const updated = store.update({
      id: created.id,
      title: ' 新标题 ',
      content: '新内容',
      tags: ['b', 'b', ' c ']
    });

    assert.equal(updated.id, created.id);
    assert.equal(updated.title, '新标题');
    assert.equal(updated.content, '新内容');
    assert.deepEqual(updated.tags, ['b', 'c']);
    assert.equal(updated.useCount, 2);
    assert.equal(updated.createdAt, created.createdAt);
    assert.equal(store.list().length, 1);

    assert.throws(() => store.update({ id: 'missing', title: 'x', content: 'y' }), /提示词不存在/);
    assert.throws(() => store.update({ id: created.id, title: '', content: 'y' }), /标题不能为空/);
  });
});

test('remove 删除记录，id 不存在时报错', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'prompts.json');
    const store = createStore(file);
    const a = store.create({ title: 'A', content: '内容A' });
    const b = store.create({ title: 'B', content: '内容B' });

    assert.deepEqual(store.remove(a.id), { ok: true });
    assert.deepEqual(
      store.list().map((p) => p.id),
      [b.id]
    );
    assert.equal(createStore(file).list().length, 1);
    assert.throws(() => store.remove(a.id), /提示词不存在/);
  });
});

test('incrementUsage 递增使用次数并落盘，不改变 updatedAt', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'prompts.json');
    const store = createStore(file);
    const created = store.create({ title: '标题', content: '内容' });

    const once = store.incrementUsage(created.id);
    const twice = store.incrementUsage(created.id);

    assert.equal(once.useCount, 1);
    assert.equal(twice.useCount, 2);
    assert.equal(twice.updatedAt, created.updatedAt);
    assert.equal(createStore(file).get(created.id).useCount, 2);
    assert.throws(() => store.incrementUsage('missing'), /提示词不存在/);
  });
});

test('损坏的 JSON 文件被备份后以空库启动', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'prompts.json');
    fs.writeFileSync(file, '{ 这不是合法 JSON', 'utf8');

    const store = createStore(file);
    assert.deepEqual(store.list(), []);

    const backups = fs.readdirSync(dir).filter((name) => name.startsWith('prompts.json.corrupt-'));
    assert.equal(backups.length, 1);
    assert.equal(fs.readFileSync(path.join(dir, backups[0]), 'utf8'), '{ 这不是合法 JSON');

    const created = store.create({ title: '新标题', content: '新内容' });
    assert.equal(createStore(file).get(created.id).title, '新标题');
  });
});

test('结构异常的数据文件被备份后以空库启动', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'prompts.json');
    fs.writeFileSync(file, JSON.stringify({ version: 1, prompts: 'oops' }), 'utf8');

    const store = createStore(file);
    assert.deepEqual(store.list(), []);
    const backups = fs.readdirSync(dir).filter((name) => name.startsWith('prompts.json.corrupt-'));
    assert.equal(backups.length, 1);
  });
});

test('加载时过滤无效记录并规范化字段', () => {
  withTempDir((dir) => {
    const file = path.join(dir, 'prompts.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        prompts: [
          { title: '有效', content: '正文', tags: [' a ', 'a', ''], useCount: 3.9, id: 'fixed-id' },
          { title: '', content: '缺少标题' },
          null,
          'string'
        ]
      }),
      'utf8'
    );

    const list = createStore(file).list();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, 'fixed-id');
    assert.deepEqual(list[0].tags, ['a']);
    assert.equal(list[0].useCount, 3);
  });
});
