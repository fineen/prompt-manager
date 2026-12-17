'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DATA_VERSION = 1;

function normalizeTags(tags) {
  if (!Array.isArray(tags)) return [];
  const result = [];
  const seen = new Set();
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const tag = raw.trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    result.push(tag);
  }
  return result;
}

function validateFields(input) {
  const source = input && typeof input === 'object' ? input : {};
  const title = typeof source.title === 'string' ? source.title.trim() : '';
  const content = typeof source.content === 'string' ? source.content.trim() : '';
  if (!title) throw new Error('标题不能为空');
  if (!content) throw new Error('提示词内容不能为空');
  return {
    title,
    content,
    tags: normalizeTags(source.tags)
  };
}

function clonePrompt(prompt) {
  return { ...prompt, tags: [...prompt.tags] };
}

function sanitizeRecord(record) {
  if (!record || typeof record !== 'object') return null;
  const title = typeof record.title === 'string' ? record.title.trim() : '';
  const content = typeof record.content === 'string' ? record.content.trim() : '';
  if (!title || !content) return null;
  const now = new Date().toISOString();
  const useCount =
    typeof record.useCount === 'number' && Number.isFinite(record.useCount) && record.useCount > 0
      ? Math.floor(record.useCount)
      : 0;
  return {
    id: typeof record.id === 'string' && record.id ? record.id : crypto.randomUUID(),
    title,
    content,
    tags: normalizeTags(record.tags),
    useCount,
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : now,
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : now
  };
}

function createStore(filePath) {
  let prompts = [];
  let loaded = false;

  function load() {
    if (loaded) return;
    loaded = true;
    if (!fs.existsSync(filePath)) {
      prompts = [];
      return;
    }
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.prompts)) {
        throw new Error('数据格式无效');
      }
      prompts = data.prompts.map(sanitizeRecord).filter(Boolean);
    } catch (err) {
      const backupPath = `${filePath}.corrupt-${Date.now()}`;
      try {
        fs.renameSync(filePath, backupPath);
      } catch (renameErr) {
        // 备份失败时仍以空库启动，避免应用无法打开
      }
      prompts = [];
    }
  }

  function persist() {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const payload = JSON.stringify({ version: DATA_VERSION, prompts }, null, 2);
    const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(tmpPath, payload, 'utf8');
      fs.renameSync(tmpPath, filePath);
    } catch (err) {
      try {
        fs.rmSync(tmpPath, { force: true });
      } catch (cleanupErr) {
        // 忽略清理失败
      }
      throw new Error(`保存数据失败：${err.message}`);
    }
  }

  function commit(mutate, rollback) {
    mutate();
    try {
      persist();
    } catch (err) {
      rollback();
      throw err;
    }
  }

  function indexOf(id) {
    return prompts.findIndex((p) => p.id === id);
  }

  function requireIndex(id) {
    const index = indexOf(id);
    if (index === -1) throw new Error('提示词不存在');
    return index;
  }

  return {
    list() {
      load();
      return prompts.map(clonePrompt);
    },

    get(id) {
      load();
      const index = indexOf(id);
      return index === -1 ? null : clonePrompt(prompts[index]);
    },

    create(input) {
      load();
      const fields = validateFields(input);
      const now = new Date().toISOString();
      const prompt = {
        id: crypto.randomUUID(),
        title: fields.title,
        content: fields.content,
        tags: fields.tags,
        useCount: 0,
        createdAt: now,
        updatedAt: now
      };
      commit(
        () => prompts.push(prompt),
        () => prompts.pop()
      );
      return clonePrompt(prompt);
    },

    update(input) {
      load();
      const source = input && typeof input === 'object' ? input : {};
      const index = requireIndex(source.id);
      const fields = validateFields(source);
      const previous = prompts[index];
      const updated = {
        ...previous,
        title: fields.title,
        content: fields.content,
        tags: fields.tags,
        updatedAt: new Date().toISOString()
      };
      commit(
        () => {
          prompts[index] = updated;
        },
        () => {
          prompts[index] = previous;
        }
      );
      return clonePrompt(updated);
    },

    remove(id) {
      load();
      const index = requireIndex(id);
      const previous = prompts[index];
      commit(
        () => prompts.splice(index, 1),
        () => prompts.splice(index, 0, previous)
      );
      return { ok: true };
    },

    incrementUsage(id) {
      load();
      const index = requireIndex(id);
      const previous = prompts[index];
      const updated = { ...previous, useCount: previous.useCount + 1 };
      commit(
        () => {
          prompts[index] = updated;
        },
        () => {
          prompts[index] = previous;
        }
      );
      return clonePrompt(updated);
    }
  };
}

module.exports = { createStore, normalizeTags };
