'use strict';

const { contextBridge, ipcRenderer } = require('electron');

async function invoke(channel, ...args) {
  const result = await ipcRenderer.invoke(channel, ...args);
  if (!result || result.ok !== true) {
    throw new Error(result && result.error ? result.error : '操作失败');
  }
  return result.data;
}

contextBridge.exposeInMainWorld('promptAPI', {
  list: () => invoke('prompts:list'),
  create: (payload) => invoke('prompts:create', payload),
  update: (payload) => invoke('prompts:update', payload),
  remove: (id) => invoke('prompts:remove', id),
  copy: (id) => invoke('prompts:copy', id)
});
